import { buildIntroductionPricingPayload } from './introductionPublicPricing.js'

/**
 * @param {import('express').Router} apiRouter
 * @param {{ pool: import('pg').Pool }} ctx
 */
export function registerPublicIntroductionApi(apiRouter, ctx) {
  const { pool } = ctx

  apiRouter.get('/public/introduction/pricing', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try {
      const payload = await buildIntroductionPricingPayload(pool)
      res.status(200).json(payload)
    } catch (error) {
      console.error('[public-introduction] pricing failed:', error instanceof Error ? error.message : error)
      res.status(500).json({ ok: false })
    }
  })
}