import { describe, it, expect } from 'vitest'
import { summarizeNewsletterRegistration } from './gaNewsletterRegistrationProgress'
describe('AI newsletter registration completion', () => {
  it('requires a nonempty batch with every image saved', () => {
    expect(summarizeNewsletterRegistration([]).complete).toBe(false)
    for (const status of ['pending','review','ready','uncertain'] as const) {
      expect(summarizeNewsletterRegistration([{code:'KB',status:'published'},{code:'DB',status}]).complete).toBe(false)
    }
  })
  it('counts saved images and distinct insurers', () => {
    expect(summarizeNewsletterRegistration([{code:'KB',status:'published'},{code:'KB',status:'published'},{code:'DB',status:'published'}])).toEqual({complete:true,published:3,companies:2})
  })
})
