require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const analyzeRoute = require('./routes/analyze');

const app = express();
const PORT = process.env.PORT || 3001;

// Ensure directories exist
const uploadsDir = path.join(__dirname, 'uploads');
const outputDir = path.join(__dirname, 'output');
[uploadsDir, outputDir].forEach(dir => {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
});

// Middleware
app.use(cors({
  origin: ['http://localhost:5173', 'http://localhost:3000'],
  methods: ['GET', 'POST'],
}));
app.use(express.json());

// Serve MIDI output files statically
app.use('/output', express.static(outputDir));
app.use('/uploads', express.static(uploadsDir));

// API Routes
app.use('/api', analyzeRoute);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', audiverisConfigured: !!(process.env.AUDIVERIS_PATH || process.env.AUDIVERIS_JAR) });
});

// Cleanup old temp files every 30 minutes
setInterval(() => {
  const maxAge = 30 * 60 * 1000; // 30 minutes
  [uploadsDir, outputDir].forEach(dir => {
    try {
      const files = fs.readdirSync(dir);
      files.forEach(file => {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        if (Date.now() - stat.mtimeMs > maxAge) {
          if (stat.isDirectory()) {
            fs.rmSync(filePath, { recursive: true, force: true });
          } else {
            fs.unlinkSync(filePath);
          }
          console.log(`[Cleanup] Removed: ${filePath}`);
        }
      });
    } catch (err) {
      console.error(`[Cleanup] Error cleaning ${dir}:`, err.message);
    }
  });
}, 30 * 60 * 1000);

app.listen(PORT, () => {
  console.log(`\n🎵 FluteScore Server running on http://localhost:${PORT}`);
  console.log(`   Audiveris JAR: ${process.env.AUDIVERIS_JAR || '⚠️  NOT CONFIGURED (set AUDIVERIS_JAR in .env)'}`);
  console.log(`   Uploads dir:   ${uploadsDir}`);
  console.log(`   Output dir:    ${outputDir}\n`);
});
