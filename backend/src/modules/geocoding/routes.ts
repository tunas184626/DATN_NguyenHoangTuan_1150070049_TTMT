import { Router } from 'express'
import { authenticate } from '../../middleware/auth.js'
import { authorizeRoles } from '../../middleware/authorization.js'
import { asyncHandler } from '../../shared/async-handler.js'
import { reverseCoordinatesSchema, reverseGeocode } from './photon.js'

export const geocodingRouter = Router()

geocodingRouter.post('/reverse', authenticate, authorizeRoles('admin', 'manager', 'technician'), asyncHandler(async (request, response) => {
  const point = reverseCoordinatesSchema.parse(request.body)
  response.setHeader('Cache-Control', 'no-store')
  response.json({ suggestion: await reverseGeocode(point) })
}))
