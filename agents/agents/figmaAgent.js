const axios = require('axios')

async function runFigmaAudit(figmaUrl) {
  // Extract file key
  const match = figmaUrl.match(
    /figma\.com\/(?:file|design)\/([a-zA-Z0-9]+)/
  )
  if (!match) throw new Error('Invalid Figma URL')
  
  const fileKey = match[1]
  const token = process.env.FIGMA_TOKEN
  
  if (!token) throw new Error(
    'FIGMA_TOKEN not configured'
  )
  
  // Get file data
  const fileRes = await axios.get(
    `https://api.figma.com/v1/files/${fileKey}`,
    { headers: { 'X-Figma-Token': token } }
  )
  
  const file = fileRes.data
  const frames = extractFrames(file.document)
  
  if (!frames.length) throw new Error(
    'No frames found in Figma file'
  )
  
  // Get images for each frame
  const frameIds = frames
    .slice(0, 10)
    .map(f => f.id)
    .join(',')
  
  const imgRes = await axios.get(
    `https://api.figma.com/v1/images/${fileKey}`,
    {
      headers: { 'X-Figma-Token': token },
      params: { 
        ids: frameIds, 
        format: 'jpg', 
        scale: 1 
      }
    }
  )
  
  const images = imgRes.data.images
  
  // Audit each frame
  const frameAudits = []
  for (const frame of frames.slice(0, 10)) {
    const imageUrl = images[frame.id]
    if (!imageUrl) continue
    
    const imgData = await axios.get(
      imageUrl, 
      { responseType: 'arraybuffer' }
    )
    const base64 = Buffer.from(
      imgData.data
    ).toString('base64')
    
    const { runImageAudit } = require('./imageAgent')
    const audit = await runImageAudit(
      base64, 'image/jpeg', 'design_mockup'
    )
    
    frameAudits.push({
      frameId: frame.id,
      frameName: frame.name,
      ...audit
    })
  }
  
  const overallScore = frameAudits.length
    ? Math.round(
        frameAudits.reduce(
          (s, f) => s + f.score, 0
        ) / frameAudits.length
      )
    : 0
  
  return {
    type: 'figma',
    fileName: file.name,
    totalFrames: frameAudits.length,
    overallScore,
    frames: frameAudits,
    generatedAt: new Date().toISOString()
  }
}

function extractFrames(node, frames = []) {
  if (
    node.type === 'FRAME' || 
    node.type === 'COMPONENT'
  ) {
    frames.push({ id: node.id, name: node.name })
  }
  if (node.children) {
    node.children.forEach(c => 
      extractFrames(c, frames)
    )
  }
  return frames.slice(0, 10)
}

module.exports = { runFigmaAudit }
