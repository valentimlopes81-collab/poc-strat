// GET /api/es            -> same as /api/nq for the S&P 500
// GET /api/es?view=vol   -> heatmap, IV term structure, skew, surface
// SPY options converted to ES=F points.

import { indexHandler } from './_lib/index-handler.js'
import { ES_CFG } from './_lib/nq-analytics.js'

export default indexHandler(ES_CFG, 'ES=F')
