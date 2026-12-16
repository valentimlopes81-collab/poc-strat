// GET /api/nq            -> levels, exposures by strike, GEX profile, 0DTE, expected move
// GET /api/nq?view=vol   -> heatmap, IV term structure, skew, surface
// QQQ options converted to NQ=F points.

import { indexHandler } from './_lib/index-handler.js'
import { NQ_CFG } from './_lib/nq-analytics.js'

export default indexHandler(NQ_CFG, 'NQ=F')
