// Vercel serverless entry: every /api/* request is rewritten here (vercel.json).
// Static pages and /public/* assets are served by Vercel's CDN from dist/.
module.exports = require("../server.js");
