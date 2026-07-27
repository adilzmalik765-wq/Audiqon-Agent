const axios = require('axios')
const Groq = require('groq-sdk')
const groq = new Groq({ 
  apiKey: process.env.GROQ_API_KEY 
})

async function runAppAudit(appUrl) {
  // Detect store
  const isPlayStore = appUrl.includes(
    'play.google.com'
  )
  const isAppStore = appUrl.includes(
    'apps.apple.com'
  )
  
  if (!isPlayStore && !isAppStore) {
    throw new Error(
      'Must be Google Play or App Store URL'
    )
  }
  
  // Scrape store listing
  const listingData = await scrapeStoreListing(
    appUrl, isPlayStore ? 'google' : 'apple'
  )
  
  // Audit the listing
  const findings = await auditListing(listingData)
  const score = calculateStoreScore(
    listingData, findings
  )
  
  return {
    type: 'app',
    store: isPlayStore ? 'Google Play' : 'App Store',
    appName: listingData.name,
    rating: listingData.rating,
    reviews: listingData.reviews,
    lastUpdated: listingData.lastUpdated,
    findings,
    score,
    generatedAt: new Date().toISOString()
  }
}

async function scrapeStoreListing(url, store) {
  const jinaRes = await axios.get(
    `https://r.jina.ai/${url}`,
    { 
      timeout: 20000,
      headers: { Accept: 'text/plain' }
    }
  )
  const text = jinaRes.data
  
  const nameMatch = text.match(/^#\s+(.+)$/m)
  const ratingMatch = text.match(
    /(\d+\.\d+)\s*(?:stars?|out of 5)/i
  )
  const reviewMatch = text.match(
    /([\d,.]+[KM]?)\s*(?:ratings?|reviews?)/i
  )
  const updatedMatch = text.match(
    /(?:Updated?|Last updated?)[:\s]+([^\n]{5,30})/i
  )
  const sizeMatch = text.match(
    /(?:Size|App size)[:\s]+([^\n]{2,20})/i
  )
  
  return {
    store,
    name: nameMatch ? 
      nameMatch[1].trim() : 'Unknown App',
    rating: ratingMatch ? 
      parseFloat(ratingMatch[1]) : null,
    reviews: reviewMatch ? 
      reviewMatch[1].trim() : null,
    lastUpdated: updatedMatch ? 
      updatedMatch[1].trim() : null,
    size: sizeMatch ? 
      sizeMatch[1].trim() : null,
    rawText: text.slice(0, 3000)
  }
}

async function auditListing(data) {
  const prompt = `Audit this app store listing 
for UX and conversion quality.

APP DATA:
Store: ${data.store}
Name: ${data.name}
Rating: ${data.rating || 'unknown'}/5
Reviews: ${data.reviews || 'unknown'}
Last updated: ${data.lastUpdated || 'unknown'}
Size: ${data.size || 'unknown'}

Listing content:
${data.rawText}

Find 4-5 specific issues with this listing.
Focus on: title clarity, description quality,
rating health, update frequency, trust signals.

Output each finding as:
SEVERITY: Critical/Major/Minor
AREA: [which aspect of the listing]
PROBLEM: [specific issue]
IMPACT: [effect on downloads]
FIX: [specific recommendation]
---`

  const response = await groq.chat.completions
    .create({
      model: 'llama-3.3-70b-versatile',
      messages: [{ role: 'user', content: prompt }],
      max_tokens: 1500,
      temperature: 0.2
    })
  
  return parseFindings(
    response.choices[0].message.content
  )
}

function parseFindings(text) {
  const findings = []
  text.split('---').forEach(block => {
    if (!block.trim()) return
    const finding = {}
    block.trim().split('\n').forEach(line => {
      if (!line.includes(':')) return
      const i = line.indexOf(':')
      const key = line.slice(0, i).trim().toLowerCase()
      const val = line.slice(i + 1).trim()
      if (key && val) finding[key] = val
    })
    if (finding.severity) findings.push(finding)
  })
  return findings
}

function calculateStoreScore(data, findings) {
  let score = 100
  
  if (data.rating !== null) {
    if (data.rating < 3.0) score -= 25
    else if (data.rating < 3.5) score -= 15
    else if (data.rating < 4.0) score -= 8
    else if (data.rating < 4.3) score -= 3
  }
  
  findings.forEach(f => {
    const s = (f.severity || '').toLowerCase()
    if (s === 'critical') score -= 15
    else if (s === 'major') score -= 8
    else if (s === 'minor') score -= 3
  })
  
  return Math.max(0, score)
}

module.exports = { runAppAudit }
