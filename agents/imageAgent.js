async function runImageAudit(
  imageBase64, mimeType, uiType = 'unknown'
) {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
    {
      method: 'POST',
      headers: { 
        'Content-Type': 'application/json' 
      },
      body: JSON.stringify({
        contents: [{
          parts: [
            {
              inline_data: {
                mime_type: mimeType || 'image/jpeg',
                data: imageBase64
              }
            },
            {
              text: `You are a senior UX designer.
              
First detect: what type of UI is this?
Reply with ONE word only from this list:
mobile_app, web_dashboard, landing_page, 
ecommerce, saas_product, design_mockup

Then audit this ${uiType} interface.
Find 4-6 specific UX issues.

For each issue output:
SEVERITY: Critical/Major/Minor
TYPE: Strategic/Functional/Surface
LOCATION: [exact UI element]
DETECTED: "[exact text or element visible]"
PROBLEM: [specific issue]
IMPACT: [business impact]
FIX: [specific recommendation]
---`
            }
          ]
        }]
      })
    }
  )
  
  const data = await response.json()
  
  if (
    !data.candidates || 
    !data.candidates[0]
  ) {
    throw new Error('Gemini returned no response')
  }
  
  const text = data.candidates[0]
    .content.parts[0].text
  
  // Detect UI type from first line
  const uiTypes = [
    'mobile_app', 'web_dashboard', 
    'landing_page', 'ecommerce', 
    'saas_product', 'design_mockup'
  ]
  const firstLine = text.split('\n')[0]
    .toLowerCase().trim()
  const detectedType = uiTypes.find(t => 
    firstLine.includes(t)
  ) || uiType
  
  const findings = parseFindings(text)
  const score = calculateScore(findings)
  
  return {
    type: 'image',
    detectedUIType: detectedType,
    findings,
    score,
    generatedAt: new Date().toISOString()
  }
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
        .trim().replace(/^"|"$/g, '')
      if (value && key) finding[key] = value
    })
    if (finding.severity && finding.problem) {
      findings.push(finding)
    }
  })
  return findings
}

function calculateScore(findings) {
  let score = 100
  findings.forEach(f => {
    const s = (f.severity || '').toLowerCase()
    if (s === 'critical') score -= 15
    else if (s === 'major') score -= 8
    else if (s === 'minor') score -= 3
  })
  return Math.max(0, score)
}

module.exports = { runImageAudit }
