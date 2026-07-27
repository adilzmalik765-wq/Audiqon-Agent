const { chromium } = require('playwright')
const axios = require('axios')
const Groq = require('groq-sdk')

const groq = new Groq({ 
  apiKey: process.env.GROQ_API_KEY 
})

async function runWebsiteAudit(url, maxPages = 3) {
  console.log(`Auditing: ${url} | Pages: ${maxPages}`)
  
  const browser = await chromium.launch({ 
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  })
  
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (compatible; Audiqon/1.0)'
  })
  
  const page = await context.newPage()
  const discoveredPages = [url]
  const auditedPages = []

  try {
    // Visit homepage and find links
    await page.goto(url, { 
      waitUntil: 'domcontentloaded',
      timeout: 30000 
    })
    
    await page.waitForTimeout(2000)
    
    // Extract internal links
    const links = await page.evaluate((baseUrl) => {
      const domain = new URL(baseUrl).hostname
      return [...document.querySelectorAll('a[href]')]
        .map(a => {
          try { 
            return new URL(a.href, baseUrl).href 
          } catch { return null }
        })
        .filter(href => {
          if (!href) return false
          try {
            const u = new URL(href)
            return u.hostname === domain &&
              !href.includes('#') &&
              !href.includes('mailto:') &&
              !href.includes('tel:') &&
              !href.includes('.pdf') &&
              !href.includes('.zip')
          } catch { return false }
        })
        .slice(0, 50)
    }, url)
    
    // Add unique discovered pages
    const uniqueLinks = [...new Set(links)]
    uniqueLinks.forEach(link => {
      if (
        !discoveredPages.includes(link) && 
        discoveredPages.length < maxPages
      ) {
        discoveredPages.push(link)
      }
    })
    
    console.log(`Found ${discoveredPages.length} pages`)
    
    // Audit each page
    for (const pageUrl of discoveredPages) {
      console.log(`Auditing page: ${pageUrl}`)
      
      try {
        if (pageUrl !== url) {
          await page.goto(pageUrl, { 
            waitUntil: 'domcontentloaded',
            timeout: 20000 
          })
          await page.waitForTimeout(1500)
        }
        
        // Screenshot
        const screenshot = await page.screenshot({ 
          type: 'jpeg',
          quality: 70,
          clip: { 
            x: 0, y: 0, 
            width: 1280, height: 800 
          }
        })
        
        // DOM via Jina
        let domText = ''
        try {
          const jinaRes = await axios.get(
            `https://r.jina.ai/${pageUrl}`,
            { 
              timeout: 15000,
              headers: { 
                'Accept': 'text/plain' 
              }
            }
          )
          domText = jinaRes.data
        } catch (e) {
          console.log('Jina failed, using page content')
          domText = await page.evaluate(() => 
            document.body.innerText.slice(0, 3000)
          )
        }
        
        // Extract evidence
        const evidence = extractPageEvidence(
          domText, pageUrl
        )
        
        // AI audit
        const findings = await generateFindings(
          pageUrl, evidence
        )
        
        // SEO check
        const seo = await checkPageSEO(page)
        
        const score = calculateScore(findings, seo)
        
        auditedPages.push({
          url: pageUrl,
          screenshot: screenshot.toString('base64'),
          evidence,
          findings,
          seo,
          score
        })
        
      } catch (pageError) {
        console.error(
          `Failed: ${pageUrl}`, pageError.message
        )
      }
    }
    
  } finally {
    await browser.close()
  }
  
  const overallScore = auditedPages.length > 0
    ? Math.round(
        auditedPages.reduce(
          (sum, p) => sum + p.score, 0
        ) / auditedPages.length
      )
    : 0
  
  return {
    type: 'website',
    websiteUrl: url,
    totalPages: auditedPages.length,
    overallScore,
    pages: auditedPages,
    generatedAt: new Date().toISOString()
  }
}

function extractPageEvidence(domText, url) {
  const lines = domText.split('\n')
  
  // H1
  const h1Line = lines.find(l => l.startsWith('# '))
  const h1 = h1Line ? 
    h1Line.replace('# ', '').trim() : 
    'not detected'
  
  // Buttons from markdown links
  const buttonPattern = /\[([^\]]{2,40})\]/g
  const buttons = []
  let match
  while ((match = buttonPattern.exec(domText)) !== null) {
    const text = match[1].trim()
    if (
      text.length > 1 && 
      text.length < 40 &&
      !buttons.includes(text) &&
      !text.startsWith('http')
    ) {
      buttons.push(text)
    }
  }
  
  // Page title
  const titleMatch = domText.match(
    /(?:Title|title):\s*(.+)/
  )
  const pageTitle = titleMatch ? 
    titleMatch[1].trim() : 
    new URL(url).pathname || 'Homepage'
  
  // Detect primary CTA
  const ctaPriority = [
    'get started', 'sign up', 'try free',
    'free trial', 'start trial', 'try demo',
    'get a demo', 'book demo', 'subscribe',
    'download', 'buy now', 'shop now'
  ]
  
  const primaryCTA = buttons.find(b =>
    ctaPriority.some(kw => 
      b.toLowerCase().includes(kw)
    )
  ) || buttons.find(b => 
    !['menu', 'log in', 'login', 
      'sign in', 'home'].includes(
      b.toLowerCase().trim()
    )
  ) || 'not detected'
  
  return {
    pageTitle,
    h1,
    primaryCTA,
    allButtons: buttons.slice(0, 10),
    rawText: domText.slice(0, 2000)
  }
}

async function generateFindings(url, evidence) {
  const prompt = `You are a senior UX auditor 
doing a professional website teardown.

PAGE: ${url}
VERIFIED EVIDENCE:
Title: ${evidence.pageTitle}
H1: ${evidence.h1}
Primary CTA: ${evidence.primaryCTA}
All buttons: ${evidence.allButtons.join(' | ')}

Audit this page. Find 3-5 real UX issues.
Be specific. Quote exact detected text.

For each issue output EXACTLY this format:
SEVERITY: [Critical OR Major OR Minor]
TYPE: [Strategic OR Functional OR Surface]
HEURISTIC: [Nielsen heuristic name]
LOCATION: [exact location on page]
DETECTED: "[exact text from evidence above]"
PROBLEM: [specific problem in 2 sentences]
IMPACT: [business impact in 1 sentence]
FIX: [specific actionable fix]
---`

  try {
    const response = await groq.chat.completions
      .create({
        model: 'llama-3.3-70b-versatile',
        messages: [{ 
          role: 'user', 
          content: prompt 
        }],
        max_tokens: 2500,
        temperature: 0.2
      })
    
    return parseFindings(
      response.choices[0].message.content
    )
    
  } catch (error) {
    console.error('Groq error:', error.message)
    return []
  }
}

async function checkPageSEO(page) {
  return await page.evaluate(() => {
    const title = document.title
    const metaDesc = document.querySelector(
      'meta[name="description"]'
    )?.content || ''
    const h1Count = document.querySelectorAll(
      'h1'
    ).length
    const ogImage = document.querySelector(
      'meta[property="og:image"]'
    )?.content
    const canonical = document.querySelector(
      'link[rel="canonical"]'
    )?.href
    const robots = document.querySelector(
      'meta[name="robots"]'
    )?.content
    
    return {
      title,
      titleLength: title.length,
      titlePass: title.length > 0 && 
        title.length <= 60,
      metaDesc,
      metaDescLength: metaDesc.length,
      metaDescPass: metaDesc.length >= 120 && 
        metaDesc.length <= 160,
      h1Count,
      h1Pass: h1Count === 1,
      ogImage: !!ogImage,
      canonical: !!canonical,
      robots: !robots || 
        !robots.includes('noindex'),
      passed: 0
    }
  }).then(seo => {
    seo.passed = [
      seo.titlePass,
      seo.metaDescPass,
      seo.h1Pass,
      seo.ogImage,
      seo.canonical,
      seo.robots
    ].filter(Boolean).length
    return seo
  })
}

function parseFindings(text) {
  const findings = []
  const blocks = text.split('---')
  
  blocks.forEach(block => {
    if (!block.trim()) return
    const finding = {}
    
    block.trim().split('\n').forEach(line => {
      if (!line.includes(':')) return
      const colonIndex = line.indexOf(':')
      const key = line.slice(0, colonIndex)
        .trim().toLowerCase()
      const value = line.slice(colonIndex + 1)
        .trim()
      
      if (value && key) {
        finding[key] = value
          .replace(/^"|"$/g, '')
          .trim()
      }
    })
    
    if (
      finding.severity && 
      finding.problem &&
      finding.fix
    ) {
      findings.push(finding)
    }
  })
  
  return findings
}

function calculateScore(findings, seo) {
  let score = 100
  
  findings.forEach(f => {
    const s = (f.severity || '').toLowerCase()
    if (s === 'critical') score -= 15
    else if (s === 'major') score -= 8
    else if (s === 'minor') score -= 3
  })
  
  if (seo) {
    const seoFails = 6 - (seo.passed || 0)
    score -= seoFails * 3
  }
  
  return Math.max(0, Math.min(100, score))
}

module.exports = { runWebsiteAudit }
