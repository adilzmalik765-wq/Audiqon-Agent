require('dotenv').config()
const express = require('express')
const cors = require('cors')

const app = express()
app.use(cors())
app.use(express.json({ limit: '50mb' }))

// Health check
app.get('/', (req, res) => {
  res.json({ 
    status: 'Audiqon Agent Running',
    version: '1.0.0',
    endpoints: [
      '/audit/website',
      '/audit/figma', 
      '/audit/app',
      '/audit/image',
      '/audit/abtest'
    ]
  })
})

// Website audit
app.post('/audit/website', async (req, res) => {
  try {
    const { url, pages = 3 } = req.body
    if (!url) return res.status(400).json({ 
      error: 'URL is required' 
    })
    
    console.log(`Starting website audit: ${url}`)
    const { runWebsiteAudit } = require(
      './agents/websiteAgent'
    )
    const result = await runWebsiteAudit(url, pages)
    res.json({ success: true, result })
    
  } catch (error) {
    console.error('Website audit error:', error)
    res.status(500).json({ 
      success: false, 
      error: error.message 
    })
  }
})

// Figma audit
app.post('/audit/figma', async (req, res) => {
  try {
    const { figmaUrl } = req.body
    if (!figmaUrl) return res.status(400).json({ 
      error: 'Figma URL is required' 
    })
    
    const { runFigmaAudit } = require(
      './agents/figmaAgent'
    )
    const result = await runFigmaAudit(figmaUrl)
    res.json({ success: true, result })
    
  } catch (error) {
    console.error('Figma audit error:', error)
    res.status(500).json({ 
      success: false, 
      error: error.message 
    })
  }
})

// App store audit
app.post('/audit/app', async (req, res) => {
  try {
    const { appUrl } = req.body
    if (!appUrl) return res.status(400).json({ 
      error: 'App URL is required' 
    })
    
    const { runAppAudit } = require(
      './agents/appAgent'
    )
    const result = await runAppAudit(appUrl)
    res.json({ success: true, result })
    
  } catch (error) {
    console.error('App audit error:', error)
    res.status(500).json({ 
      success: false, 
      error: error.message 
    })
  }
})

// Image audit
app.post('/audit/image', async (req, res) => {
  try {
    const { 
      imageBase64, 
      mimeType, 
      uiType = 'unknown' 
    } = req.body
    
    if (!imageBase64) return res.status(400).json({ 
      error: 'Image is required' 
    })
    
    const { runImageAudit } = require(
      './agents/imageAgent'
    )
    const result = await runImageAudit(
      imageBase64, mimeType, uiType
    )
    res.json({ success: true, result })
    
  } catch (error) {
    console.error('Image audit error:', error)
    res.status(500).json({ 
      success: false, 
      error: error.message 
    })
  }
})

// A/B test
app.post('/audit/abtest', async (req, res) => {
  try {
    const { 
      imageABase64, 
      imageBBase64, 
      goal,
      labelA = 'Design A',
      labelB = 'Design B'
    } = req.body
    
    if (!imageABase64 || !imageBBase64) {
      return res.status(400).json({ 
        error: 'Both images are required' 
      })
    }
    
    const { runABTest } = require(
      './agents/abtestAgent'
    )
    const result = await runABTest(
      imageABase64, 
      imageBBase64, 
      goal, 
      labelA, 
      labelB
    )
    res.json({ success: true, result })
    
  } catch (error) {
    console.error('AB test error:', error)
    res.status(500).json({ 
      success: false, 
      error: error.message 
    })
  }
})

const PORT = process.env.PORT || 3000
app.listen(PORT, () => {
  console.log(`Audiqon agent on port ${PORT}`)
})
