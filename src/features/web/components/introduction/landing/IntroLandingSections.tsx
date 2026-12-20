import type { ReactNode } from 'react'
import {
  INTRO_CONTACT,
  INTRO_DOWNLOAD,
  INTRO_FEATURE_SECTIONS,
  INTRO_HERO,
  INTRO_MOBILE_APP,
  INTRO_PC_DASHBOARD,
  INTRO_PHONE_DISPLAY,
  INTRO_SCREEN_SHOTS,
  INTRO_SOLUTION_BRIDGE,
  INTRO_SYNC,
  INTRO_TEL_HREF,
} from '../../../config/introductionLandingContent'
import {
  INTRODUCTION_PRICING_INITIAL,
  type IntroductionPricingState,
} from '../../../hooks/useIntroductionPricing'
import IntroContactForm from './IntroContactForm'
import { IntroCouponCard, IntroCouponSection, IntroPricingSection } from './IntroPricingBlock'
import { IntroScreenFigure } from './IntroScreenFigure'
import {
  IntroChipList,
  IntroSectionHeading,
  IntroSectionLink,
  IntroSectionShell,
} from './introLandingPrimitives'

const CTA_TARGET = {
  download: 'download',
  solution: 'solution',
  contact: 'contact',
} as const

type IntroSectionProps = {
  goToSection: (id: string) => void
}

type IntroLandingSectionsProps = IntroSectionProps & {
  contactForm?: ReactNode
  promoSlot?: ReactNode
  pricing?: IntroductionPricingState
}

type IntroCoupon = IntroductionPricingState['coupon']

function HeroSection({ goToSection, coupon }: IntroSectionProps & { coupon: IntroCoupon }) {
  return (
    <IntroSectionShell id="overview" tone="hero">
      <IntroSectionHeading
        sectionId="overview"
        eyebrow={INTRO_HERO.eyebrow}
        title={INTRO_HERO.title}
        body={INTRO_HERO.body}
        asPageTitle
      />
      <div className="intro-landing-hero__actions">
        <IntroSectionLink
          sectionId={CTA_TARGET.download}
          className="intro-landing-btn intro-landing-btn--primary"
          onNavigate={goToSection}
        >
          {coupon ? `${coupon.freeMonths}${INTRO_HERO.trialCtaSuffix}` : INTRO_HERO.primaryCta}
        </IntroSectionLink>
        <IntroSectionLink
          sectionId={CTA_TARGET.solution}
          className="intro-landing-btn intro-landing-btn--secondary"
          onNavigate={goToSection}
        >
          {INTRO_HERO.secondaryCta}
        </IntroSectionLink>
      </div>
      <p className="intro-landing-hero__helper">
        {coupon ? (
          <strong>{INTRO_HERO.trialSteps}</strong>
        ) : (
          <>
            <strong>{INTRO_HERO.helperStrong}</strong>
            <span>{INTRO_HERO.helperSub}</span>
          </>
        )}
      </p>
      <IntroChipList
        items={INTRO_HERO.diagramSources}
        label="ONE FC로 통합되는 업무"
        className="intro-landing-hero__sources"
      />
    </IntroSectionShell>
  )
}

function PcDashboardSection() {
  return (
    <IntroSectionShell id="pc-dashboard" tone="soft">
      <IntroSectionHeading
        sectionId="pc-dashboard"
        eyebrow={INTRO_PC_DASHBOARD.eyebrow}
        title={INTRO_PC_DASHBOARD.title}
        body={INTRO_PC_DASHBOARD.body}
      />
      <IntroScreenFigure image={INTRO_SCREEN_SHOTS.pcDashboard} loading="eager" />
    </IntroSectionShell>
  )
}

function MobileAppSection() {
  return (
    <IntroSectionShell id="mobile-app" tone="light">
      <IntroSectionHeading
        sectionId="mobile-app"
        eyebrow={INTRO_MOBILE_APP.eyebrow}
        title={INTRO_MOBILE_APP.title}
        body={INTRO_MOBILE_APP.body}
      />
      <p className="intro-landing-mobile__label">{INTRO_MOBILE_APP.screenLabel}</p>
      <div className="intro-landing-mobile__screens">
        <IntroScreenFigure image={INTRO_SCREEN_SHOTS.mobileDashboard} />
        <IntroScreenFigure image={INTRO_SCREEN_SHOTS.mobileCustomers} />
      </div>
    </IntroSectionShell>
  )
}

function SolutionBridgeSection() {
  return (
    <IntroSectionShell id="solution" tone="soft">
      <IntroSectionHeading
        sectionId="solution"
        eyebrow={INTRO_SOLUTION_BRIDGE.eyebrow}
        title={INTRO_SOLUTION_BRIDGE.title}
        body={INTRO_SOLUTION_BRIDGE.body}
      />
    </IntroSectionShell>
  )
}

function FeatureSection() {
  return (
    <>
      {INTRO_FEATURE_SECTIONS.map((feature) => {
        const image = feature.imageKey ? INTRO_SCREEN_SHOTS[feature.imageKey] : undefined
        const isComing = feature.availability === 'coming'

        return (
          <IntroSectionShell key={feature.id} id={feature.id} tone={isComing ? 'soft' : 'light'}>
            <IntroSectionHeading
              sectionId={feature.id}
              eyebrow={feature.eyebrow}
              title={feature.title}
              body={isComing ? feature.comingBody : feature.body}
            />
            {isComing ? (
              <p className="intro-landing-availability">
                <span className="intro-landing-availability__badge">{feature.comingBadge}</span>
                <span>{feature.comingBody}</span>
              </p>
            ) : (
              <IntroChipList items={feature.bullets} label={`${feature.title} 기능`} className="intro-landing-feature__chips" />
            )}
            {image && !isComing ? <IntroScreenFigure image={image} /> : null}
            {feature.extraNote ? <p className="intro-landing-note">{feature.extraNote}</p> : null}
          </IntroSectionShell>
        )
      })}
    </>
  )
}

function SyncSection() {
  return (
    <IntroSectionShell id="sync" tone="soft">
      <IntroSectionHeading
        sectionId="sync"
        eyebrow={INTRO_SYNC.eyebrow}
        title={INTRO_SYNC.title}
        body={INTRO_SYNC.body}
      />
      <div className="intro-landing-sync">
        {INTRO_SYNC.devices.map((device) => (
          <article key={device.title} className="intro-landing-sync__card">
            <h3 className="intro-landing-sync__card-title">{device.title}</h3>
            <p className="intro-landing-sync__card-desc">{device.desc}</p>
          </article>
        ))}
      </div>
    </IntroSectionShell>
  )
}

type IntroDownloadCard = (typeof INTRO_DOWNLOAD.cards)[number]

function IntroDownloadCardLink({ card }: { card: IntroDownloadCard }) {
  const className = 'intro-landing-btn intro-landing-btn--primary intro-landing-btn--block'

  if (card.external) {
    return (
      <a className={className} href={card.href} target="_blank" rel="noopener noreferrer">
        {card.button}
      </a>
    )
  }

  const downloadable = 'download' in card && card.download === true
  return (
    <a className={className} href={card.href} {...(downloadable ? { download: true } : {})}>
      {card.button}
    </a>
  )
}

function DownloadSection({ coupon }: { coupon: IntroCoupon }) {
  return (
    <IntroSectionShell id="download" tone="light">
      <IntroSectionHeading
        sectionId="download"
        eyebrow={INTRO_DOWNLOAD.eyebrow}
        title={INTRO_DOWNLOAD.title}
        body={INTRO_DOWNLOAD.body}
      />
      <div className="intro-landing-download__steps">
        <h3 className="intro-landing-download__steps-title">{INTRO_DOWNLOAD.stepsTitle}</h3>
        <ol className="intro-landing-steps">
          {INTRO_DOWNLOAD.steps.map((step) => (
            <li key={step.num} className="intro-landing-steps__item">
              <span className="intro-landing-steps__num" aria-hidden="true">
                {step.num}
              </span>
              <span className="intro-landing-steps__text">
                <strong>{step.title}</strong>
                <span>{step.desc}</span>
              </span>
            </li>
          ))}
        </ol>
        <p className="intro-landing-note">{INTRO_DOWNLOAD.accountNote}</p>
      </div>
      {coupon ? <IntroCouponCard coupon={coupon} codeTestId="intro-download-coupon-code" /> : null}
      <div className="intro-landing-download__cards">
        {INTRO_DOWNLOAD.cards.map((card) => (
          <article key={card.id} className="intro-landing-download__card">
            <p className="intro-landing-download__card-eyebrow">{card.eyebrow}</p>
            <h3 className="intro-landing-download__card-title">{card.title}</h3>
            <p className="intro-landing-download__card-desc">{card.desc}</p>
            <IntroDownloadCardLink card={card} />
            <p className="intro-landing-download__card-note">{card.note}</p>
          </article>
        ))}
      </div>
    </IntroSectionShell>
  )
}

function ContactSection({ goToSection, contactForm }: IntroLandingSectionsProps) {
  return (
    <IntroSectionShell id="contact" tone="soft">
      <IntroSectionHeading
        sectionId="contact"
        eyebrow={INTRO_CONTACT.eyebrow}
        title={INTRO_CONTACT.title}
        body={INTRO_CONTACT.body}
      />
      <div className="intro-landing-contact">
        <aside className="intro-landing-contact__aside">
          <article className="intro-landing-contact__phone">
            <h3 className="intro-landing-contact__phone-title">{INTRO_CONTACT.phoneTitle}</h3>
            <a className="intro-landing-contact__phone-number" href={INTRO_TEL_HREF}>
              {INTRO_PHONE_DISPLAY}
            </a>
            <p className="intro-landing-contact__phone-hours">{INTRO_CONTACT.phoneHours}</p>
          </article>

          <article className="intro-landing-contact__topics">
            <h3 className="intro-landing-contact__topics-title">{INTRO_CONTACT.topicsTitle}</h3>
            <ul className="intro-landing-contact__topics-list">
              {INTRO_CONTACT.topics.map((topic) => (
                <li key={topic}>{topic}</li>
              ))}
            </ul>
          </article>

          <p className="intro-landing-contact__self-serve">
            <span>{INTRO_CONTACT.selfServeTitle}</span>
            <IntroSectionLink
              sectionId={CTA_TARGET.download}
              className="intro-landing-btn intro-landing-btn--secondary intro-landing-btn--sm"
              onNavigate={goToSection}
            >
              {INTRO_CONTACT.selfServeLink}
            </IntroSectionLink>
          </p>
        </aside>

        <div className="intro-landing-contact__form">
          <h3 className="intro-landing-contact__form-title">{INTRO_CONTACT.formTitle}</h3>
          {contactForm ?? <IntroContactForm />}
        </div>
      </div>
    </IntroSectionShell>
  )
}

export function IntroLandingSections({
  goToSection,
  contactForm,
  promoSlot,
  pricing = INTRODUCTION_PRICING_INITIAL,
}: IntroLandingSectionsProps) {
  const coupon = pricing.status === 'ready' && pricing.coupon && pricing.coupon.freeMonths > 0
    ? pricing.coupon
    : null

  return (
    <>
      <HeroSection goToSection={goToSection} coupon={coupon} />
      {promoSlot}
      <PcDashboardSection />
      <MobileAppSection />
      <SolutionBridgeSection />
      <FeatureSection />
      <SyncSection />
      <IntroPricingSection pricing={pricing} goToSection={goToSection} />
      <IntroCouponSection pricing={pricing} />
      <DownloadSection coupon={coupon} />
      <ContactSection goToSection={goToSection} contactForm={contactForm} />
    </>
  )
}

export default IntroLandingSections