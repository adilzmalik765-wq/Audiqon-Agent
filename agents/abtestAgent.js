const Groq = require('groq-sdk')
const groq = new Groq({ 
  apiKey: process.env.GROQ_API_KEY 
})

async function runABTest(
  imageABase64, imageBBase64, 
  goal, labelA, labelB
) {
  // Analyze both designs with Gemini
  const [analysisA, analysisB] = await Promise.all([
    analyzeDesign(imageABase64, labelA),
    analyzeDesign(imageBBase64, labelB)
  ])
  
  // Compare with Groq
  const comparison = await compareDesigns(
    analysisA, analysisB, goal, labelA, labelB
  )
  
  return {
    type: 'abtest',
    goal,
    labelA,
    labelB,
    analysisA,
    analysisB,
    comparison,
    winner: comparison.overallWinner,
    predictedLift: comparison.predictedLift,
    generatedAt: new Date().toISOString()
  }
}

async function analyzeDesign(base64, label) {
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
                mime_type: 'image/jpeg',
                data: base64
              }
            },
            {
              text: `Analyze this UI design 
called "${label}". Extract:

1. Primary headline text (exact)
2. Primary CTA button text and color
3. Number of CTAs visible
4. Background: dark or light
5. First element that draws attention
6. Estimated reading time to reach CTA
7. Trust signals visible
8. Overall mood: professional/playful/minimal

Be specific. Quote exact text you can see.`
            }
          ]
        }]
      })
    }
  )
  
  const data = await response.json()
  return {
    label,
    analysis: data.candidates[0]
      .content.parts[0].text
  }
}

async function compareDesigns(
  a, b, goal, labelA, labelB
) {
  const prompt = `You are a senior CRO expert.

GOAL: ${goal}

DESIGN ${labelA} ANALYSIS:
${a.analysis}

DESIGN ${labelB} ANALYSIS:
${b.analysis}

Compare both designs for the stated goal.
Be decisive. Pick a winner for each area.

Output this exact format:

AREA: First impression
WINNER: ${labelA} or ${labelB} or Tie
CONFIDENCE: High or Medium or Low
REASON: [one sentence]
---
AREA: CTA clarity
WINNER: ${labelA} or ${labelB} or Tie
CONFIDENCE: High or Medium or Low
REASON: [one sentence]
---
AREA: Visual hierarchy
WINNER: ${labelA} or ${labelB} or Tie
CONFIDENCE: High or Medium or Low
REASON: [one sentence]
---
AREA: Trust signals
WINNER: ${labelA} or ${labelB} or Tie
CONFIDENCE: High or Medium or Low
REASON: [one sentence]
---
AREA: Cognitive load
WINNER: ${labelA} or ${labelB} or Tie
CONFIDENCE: High or Medium or Low
REASON: [one sentence]
---
AREA: Copy clarity
WINNER: ${labelA} or ${labelB} or Tie
CONFIDENCE: High or Medium or Low
REASON: [one sentence]
---
OVERALL_WINNER: ${labelA} or ${labelB}
PREDICTED_LIFT: X-Y%
CONFIDENCE: High or Medium or Low
RECOMMENDATION: [2-3 sentences]
STEAL_FROM_LOSER: [3 specific elements]`

  const response = await groq.chat.completions
    .create({
      model: 'llama-3.3-70b-versatile',
      messages: [{ 
        role: 'user', 
        content: prompt 
      }],
      max_tokens: 2000,
      temperature: 0.2
    })
  
  const text = response.choices[0]
    .message.content
  
  // Parse areas
  const areas = []
  const blocks = text.split('---')
  
  blocks.forEach(block => {
    if (!block.includes('AREA:')) return
    const area = {}
    block.trim().split('\n').forEach(line => {
      if (line.startsWith('AREA:'))
        area.area = line.replace('AREA:', '').trim()
      if (line.startsWith('WINNER:'))
        area.winner = line.replace('WINNER:', '').trim()
      if (line.startsWith('CONFIDENCE:'))
        area.confidence = line.replace(
          'CONFIDENCE:', ''
        ).trim()
      if (line.startsWith('REASON:'))
        area.reason = line.replace('REASON:', '').trim()
    })
    if (area.area) areas.push(area)
  })
  
  // Parse overall
  const overallWinnerMatch = text.match(
    /OVERALL_WINNER:\s*(.+)/
  )
  const liftMatch = text.match(
    /PREDICTED_LIFT:\s*(.+)/
  )
  const recMatch = text.match(
    /RECOMMENDATION:\s*(.+)/
  )
  const stealMatch = text.match(
    /STEAL_FROM_LOSER:\s*(.+)/
  )
  
  return {
    areas,
    overallWinner: overallWinnerMatch ? 
      overallWinnerMatch[1].trim() : labelB,
    predictedLift: liftMatch ? 
      liftMatch[1].trim() : '5-15%',
    recommendation: recMatch ? 
      recMatch[1].trim() : '',
    stealFromLoser: stealMatch ? 
      stealMatch[1].trim() : ''
  }
}

module.exports = { runABTest }
