/* CoDev — data, auth & store layer.
 * Supabase-backed (real Auth + Postgres + RLS) when configured; localStorage fallback otherwise.
 * All store/auth methods are async (return Promises).
 */
window.CODEV = (function () {
  const RAW_URL = 'https://zfjwbdfaxgvdwepmkwce.supabase.co/rest/v1/';
  const KEY = 'sb_publishable_cCeODQr-6RbZQ98vQ1awnA_FK5wiljs';
  const BASE = RAW_URL.replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
  const configured = !!(BASE && KEY && KEY.indexOf('sb_') === 0);

  const CFG = {
    brand: 'CoDev', tagline: 'Property Co-Development', configured,
    // Listing content limits (single source of truth — change here to adjust everywhere).
    // Enforced on the frontend (maxlength + validation) and the data layer below; the DB
    // trigger in LISTING-LIMITS.sql enforces them server-side too.
    LIMITS: { TITLE: 60, SUMMARY: 250, DESCRIPTION: 3000 },

    // ===== Developer listing, subscription & advertising catalogue =====
    // Single source of truth for plans/prices/entitlements — edit here (admin-configurable
    // without touching logic). Quarterly = monthly×3 −10%, annual = monthly×12 −20%.
    PAYMENTS: {
      currency: 'NGN', symbol: '₦',
      // Set a Paystack PUBLIC key to enable instant card/bank payments at checkout.
      // Leave blank to use bank-transfer + voucher/complimentary activation only.
      paystackPublicKey: '',
      bank: { bankName: '', accountName: 'CoDev Property', accountNumber: '',
        note: 'Pay to the account above and quote your order reference as the transfer narration. Access is activated once CoDev confirms the transfer.' }
    },
    BILLING: {
      monthly:   { label: 'Monthly',   mult: 1,  disc: 0,    suffix: '/mo' },
      quarterly: { label: 'Quarterly', mult: 3,  disc: 0.10, suffix: '/qtr' },
      annual:    { label: 'Annual',    mult: 12, disc: 0.20, suffix: '/yr' }
    },
    PACKAGES: [
      { id: 'pilot', name: 'Pilot Partner', monthly: 0, free: true, listings: 5, featured: 0, badge: 'By approval',
        blurb: 'Complimentary access for approved pilot & strategic partners (90 days).',
        features: ['5 active listings', 'Company profile', 'Enquiries', 'Basic analytics', 'Invitation / admin approval'] },
      { id: 'standard', name: 'Standard', monthly: 15000, listings: 5, featured: 0,
        blurb: 'Everything a growing developer needs to list and sell.',
        features: ['5 active listings', 'Company profile', 'Enquiries', 'Analytics', 'Self-service management'] },
      { id: 'professional', name: 'Professional', monthly: 35000, listings: 20, featured: 3, popular: true,
        blurb: 'More listings, featured slots and conversion insight.',
        features: ['20 active listings', '3 featured slots', 'Enhanced profile', 'Conversion dashboard', 'Priority support'] },
      { id: 'premium', name: 'Premium', monthly: 75000, listings: 100, featured: 10,
        blurb: 'Maximum exposure, promotion and a dedicated manager.',
        features: ['100 active listings', '10 featured slots', 'Rotating homepage exposure', 'Social promotion', 'Dedicated account manager'] },
      { id: 'enterprise', name: 'Enterprise', monthly: null, bespoke: true, listings: null, featured: null,
        blurb: 'Negotiated entitlements and services for large portfolios.',
        features: ['Negotiated entitlements & services', 'Custom integrations', 'Volume pricing'] }
    ],
    ADVERTISING: [
      { id: 'addlisting',     name: 'Additional standard listing', days: 30, fee: 5000 },
      { id: 'boost',          name: 'Listing boost',               days: 7,  fee: 5000 },
      { id: 'featprop',       name: 'Featured property',           days: 30, fee: 15000 },
      { id: 'featdev',        name: 'Featured development',        days: 30, fee: 35000 },
      { id: 'homeprop',       name: 'Homepage featured property',  days: 30, fee: 50000 },
      { id: 'homebanner',     name: 'Homepage banner',             days: 30, fee: 100000 },
      { id: 'spotlight',      name: 'Developer spotlight',         days: 30, fee: 50000 },
      { id: 'social',         name: 'Social media promotion',      days: 0,  fee: 25000,  from: true },
      { id: 'diasporaemail',  name: 'Diaspora email campaign',     days: 0,  fee: 50000,  from: true },
      { id: 'diasporawebinar',name: 'Diaspora webinar',            days: 0,  fee: 150000, from: true },
      { id: 'digital',        name: 'Dedicated digital campaign',  days: 0,  fee: null,   onrequest: true }
    ],
    // Voucher & complimentary codes. type: percent | fixed | freeperiod | adtrial. one voucher per order.
    VOUCHERS: [
      { code: 'CODEVPILOT100', type: 'percent',    value: 100, label: 'Full waiver — 100%' },
      { code: 'CODEV50',       type: 'percent',    value: 50,  label: '50% off' },
      { code: 'WELCOME10K',    type: 'fixed',      value: 10000, label: '₦10,000 off' },
      { code: 'PILOT90',       type: 'freeperiod', value: 90,  label: '90-day free period' },
      { code: 'FEATUREFREE',   type: 'adtrial',    value: 100, label: 'Selected featured service free', scope: 'advertising' },
      { code: 'PARTNER25',     type: 'percent',    value: 25,  label: 'Partner — 25%' },
      { code: 'REFER20',       type: 'percent',    value: 20,  label: 'Referral — 20%' },
      { code: 'RENEW20',       type: 'percent',    value: 20,  label: 'Renewal — 20%' }
    ],
    JOURNEY: [
      ['Express interest', 'Tell us about your company and developments.'],
      ['Qualification', 'CoDev reviews and approves your developer account.'],
      ['Activate account', 'Approved developers access the portal.'],
      ['Choose a package', 'Compare plans, billing periods and terms.'],
      ['Apply a voucher', 'Enter any code — we validate eligibility and revise the total.'],
      ['Checkout', 'Pay by card/transfer, or activate a complimentary plan — get a receipt.'],
      ['Create listings', 'Add property details, pricing, media and documents.'],
      ['Review', 'CoDev completes listing checks and approves or returns for correction.'],
      ['Publish', 'Only approved listings with valid entitlements go live.'],
      ['Manage & grow', 'Track enquiries, buy promotions, monitor performance and renew.']
    ],
    ADMIN_EMAIL: 'admin@codevproperty.com',
    ROLES: ['investor', 'developer', 'visitor'],
    // Suggested locations for the List-a-property form (developers can type any location too).
    // The public "filter by location" dropdown is built from the actual listings, so it grows
    // automatically as new cities/areas are uploaded.
    LOCATIONS: ['Lagos - Ikoyi', 'Lagos - Victoria Island', 'Lagos - Lekki', 'Lagos - Lekki Phase 1',
                'Lagos - Ajah', 'Lagos - Ikeja GRA', 'Lagos - Ikeja', 'Lagos - Yaba', 'Lagos - Magodo',
                'Lagos - Ogudu', 'Lagos - Gbagada', 'Lagos - Surulere', 'Lagos - Epe', 'Lagos - Ibeju-Lekki',
                'Abuja - Maitama', 'Abuja - Asokoro', 'Abuja - Wuse 2', 'Abuja - Jabi', 'Abuja - Gwarinpa',
                'Port Harcourt', 'Port Harcourt - GRA', 'Ibadan', 'Enugu', 'Abeokuta', 'Kano',
                'Benin City', 'Uyo', 'Owerri', 'Kaduna', 'Calabar', 'Jos', 'Warri', 'Asaba',
                'Awka', 'Akure', 'Ilorin', 'Abuja - Lokogoma', 'Abuja - Lugbe', 'Abuja - Kubwa'],
    STAGES: ['Land / Commencement', 'Foundation', 'Structural Frame', 'Building Envelope',
             'Mechanical & Electrical', 'Finishing', 'Completion / Handover'],
    // Property types for the listing entry (admin + developer submission).
    PROPERTY_TYPES: ['Apartment / Flat', 'Studio Apartment', 'Penthouse', 'Maisonette',
             'Terraced House', 'Townhouse', 'Semi-Detached House', 'Detached House', 'Bungalow',
             'Residential Land', 'Commercial Land', 'Mixed-Use Land',
             'Office', 'Shop / Retail Unit', 'Warehouse', 'Industrial Property',
             'Hotel / Hospitality Property', 'Mixed-Use Development', 'Other'],
    // Property types that are residential dwellings — the Bedrooms field shows only for these.
    RESIDENTIAL_TYPES: ['Apartment / Flat', 'Studio Apartment', 'Penthouse', 'Maisonette',
             'Terraced House', 'Townhouse', 'Semi-Detached House', 'Detached House', 'Bungalow'],
    LAND_TYPES: ['Residential Land', 'Commercial Land', 'Mixed-Use Land'],
    BEDROOMS: ['Studio', '1 Bedroom', '2 Bedrooms', '3 Bedrooms', '4 Bedrooms', '5 Bedrooms', '6+ Bedrooms'],
    // Assurance & verification: key documents a developer submits per listing. Extensible —
    // add rows here (key must be stable & unique). The legal partner reviews each on their
    // dashboard; buyers see the verification status (not the files).
    REQUIRED_DOCS: [
      { key: 'title_co',        label: 'Title Ownership / C of O' },
      { key: 'title_reg',       label: 'Title Registration / Perfection' },
      { key: 'survey_reg',      label: 'Approved Survey Registration' },
      { key: 'site_layout',     label: 'Site Layout' },
      { key: 'approvals',       label: 'Approvals and Consents' },
      { key: 'spv_jv',          label: 'SPV / JV Agreements' },
    ],
    // Document review lifecycle. 'awaiting' = not yet submitted by the developer.
    DOC_STATUSES: [
      ['awaiting',     'Awaiting submission'],
      ['under_review', 'Under review'],
      ['cleared',      'Verified / cleared'],
      ['rejected',     'Action required'],
    ],
    // Default milestone schedule (name + % of funding released). Admin can edit per development.
    MILESTONE_TEMPLATE: [
      { name: 'Commitment / SPV Entry', pct: 10 }, { name: 'Land / Commencement', pct: 15 },
      { name: 'Foundation', pct: 15 }, { name: 'Structural Frame', pct: 20 },
      { name: 'Building Envelope / Roofing', pct: 10 }, { name: 'Mechanical & Electrical', pct: 10 },
      { name: 'Finishing', pct: 15 }, { name: 'Completion / Handover', pct: 5 },
    ],
    MILESTONE_STATUS: ['pending', 'in-progress', 'certified'],
    // Display labels for milestone (payment-release) status; keys above stay stable in the DB.
    MILESTONE_STATUS_LABELS: { 'pending': 'Payment Pending', 'in-progress': 'Payment in-Progress', 'certified': 'Payment Completed' },
    // Investor amount bands are anchored in USD; these rates convert them for display.
    // A super admin can edit them (persisted in platform_settings — see PLATFORM-SETTINGS.sql).
    CURRENCIES: ['USD', 'NGN', 'GBP'],
    CURRENCY_SYMBOLS: { USD: '$', NGN: '₦', GBP: '£' },
    FX_DEFAULT: { USD: 1, NGN: 1600, GBP: 0.79 },
    // Marketing campaigns surfaced in the admin "Campaigns" tab (shareable to every
    // platform + email). Super-admin edits persist to platform_settings key 'campaigns';
    // falls back to this default.
    CAMPAIGNS_DEFAULT: [{
      id: 'xmas2026',
      title: 'Merry Christmas 2026',
      tag: 'Seasonal · Live',
      desc: 'Festive gift-unwrap thank-you microsite for clients, developers & partners.',
      live: 'https://nubridgemd1.github.io/codevproperty-christmas/',
      card: 'https://nubridgemd1.github.io/codevproperty-christmas/share-card.png',
      msg: '🎄 Merry Christmas from CoDev Property! A little something for you — tap to unwrap:',
      emailSubject: 'Merry Christmas from CoDev Property 🎄',
      emailText: `Merry Christmas from CoDev Property 🎄

Wishing you a Merry Christmas and a prosperous new year — from all of us at CoDev Property.

Thank you for co-developing, reserving and dreaming with us this year. As a little thank-you, we've wrapped something festive for you:

🎁 Unwrap your gift: https://nubridgemd1.github.io/codevproperty-christmas/

Heading into the new year, we're here to help you build wealth through property — verified co-development projects, assurance-backed documents, Capital City Estates and secure payments.

Merry Christmas!
The CoDev Property Team · Co-develop · Own · Build · codevproperty.com`,
      caps: {
        whatsapp: '🎄 Merry Christmas from CoDev Property! A little something for you — tap to unwrap: https://nubridgemd1.github.io/codevproperty-christmas/',
        facebook: `🎄 Merry Christmas from the CoDev Property family! To everyone building wealth through property with us this year — thank you. We've wrapped a little festive gift for you. Tap to unwrap 🎁
https://nubridgemd1.github.io/codevproperty-christmas/
#CoDevProperty #MerryChristmas #RealEstate #PropertyInvestment`,
        x: `🎄 Merry Christmas from CoDev Property! A little gift for the people co-developing, owning & building with us. Tap to unwrap 🎁
https://nubridgemd1.github.io/codevproperty-christmas/`,
        linkedin: `As 2026 closes, thank you to every investor, developer and partner who co-developed, reserved and built with CoDev Property this year. Wishing you a Merry Christmas and a prosperous new year — here's a little festive thank-you from our team. 🎄🎁
https://nubridgemd1.github.io/codevproperty-christmas/`
      },
      emailHtml: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><title>Merry Christmas from CoDev Property</title></head>
<body style="margin:0;padding:0;background:#EEF2F6;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#EEF2F6;font-size:1px;line-height:1px;">Merry Christmas from all of us at CoDev Property — a little gift for you. 🎄</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#EEF2F6;"><tr><td align="center" style="padding:26px 14px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #DCE4EC;font-family:Arial,Helvetica,sans-serif;">
<tr><td align="center" style="padding:26px 24px 16px;background:#FFFFFF;"><img src="https://nubridgemd1.github.io/codevproperty-christmas/logo.png" width="230" alt="CoDev — Property Co-Development" style="display:block;width:230px;max-width:72%;height:auto;border:0;"></td></tr>
<tr><td align="center" bgcolor="#0F2233" style="background:#0F2233;background:linear-gradient(135deg,#1D4063 0%,#0F2233 55%,#07131F 100%);padding:34px 26px;border-top:3px solid #C79A4F;border-bottom:3px solid #C79A4F;"><div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;letter-spacing:4px;color:#E2C182;text-transform:uppercase;font-weight:bold;">🎄&nbsp;&nbsp;Merry Christmas&nbsp;&nbsp;❄️</div><div style="font-family:Georgia,serif;font-size:40px;line-height:1.15;color:#FFFFFF;margin-top:10px;font-weight:bold;">A gift for you.</div><div style="font-family:Georgia,serif;font-style:italic;font-size:17px;color:#E2C182;margin-top:8px;">From our family to yours.</div></td></tr>
<tr><td style="padding:34px 40px 10px;background:#FFFFFF;"><div style="font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:2.5px;color:#B5892F;text-transform:uppercase;font-weight:bold;text-align:center;">Season's greetings</div><p style="font-family:Georgia,serif;font-size:20px;line-height:1.6;color:#1b2a3a;text-align:center;margin:14px 0 0;">Wishing you a <b style="color:#2F7D5B;">Merry Christmas</b> and a prosperous new year — from all of us at <b style="color:#0F2233;">CoDev Property</b>.</p><p style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.7;color:#44566a;text-align:center;margin:16px 0 0;">Thank you for co-developing, reserving and dreaming with us this year. As a little thank-you, we've wrapped something festive for you — tap below to unwrap it.</p></td></tr>
<tr><td align="center" style="padding:24px 40px 6px;background:#FFFFFF;"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#B5892F" style="border-radius:40px;background:#B5892F;background:linear-gradient(135deg,#D2A556 0%,#A9782F 100%);"><a href="https://nubridgemd1.github.io/codevproperty-christmas/" style="display:inline-block;padding:15px 40px;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;color:#1B1405;text-decoration:none;border-radius:40px;letter-spacing:.3px;">🎁&nbsp; Unwrap your gift</a></td></tr></table></td></tr>
<tr><td align="center" style="padding:20px 40px 8px;background:#FFFFFF;"><a href="https://nubridgemd1.github.io/codevproperty-christmas/"><img src="https://nubridgemd1.github.io/codevproperty-christmas/share-card.png" width="520" alt="Merry Christmas from CoDev Property" style="display:block;width:100%;max-width:520px;height:auto;border:3px solid #C79A4F;border-radius:14px;"></a></td></tr>
<tr><td style="padding:8px 40px 4px;background:#FFFFFF;"><p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.7;color:#6b7c90;text-align:center;margin:0;">Heading into the new year, we're here to help you build wealth through property — verified co-development projects, assurance-backed documents, Capital City Estates and secure payments, all in one place.</p></td></tr>
<tr><td align="center" style="padding:14px 40px 30px;background:#FFFFFF;"><p style="font-family:Georgia,serif;font-size:18px;color:#2F7D5B;margin:0;font-weight:bold;">Merry Christmas!</p><p style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#44566a;margin:6px 0 0;">Warmly,<br><b style="color:#0F2233;">The CoDev Property Team</b> · <span style="color:#B5892F;">Co-develop · Own · Build</span></p></td></tr>
<tr><td align="center" bgcolor="#0F2233" style="background:#0F2233;padding:22px 30px;"><div style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#b9cadb;line-height:1.7;"><a href="https://codevproperty.com" style="color:#ffffff;text-decoration:none;">codevproperty.com</a> &nbsp;·&nbsp; <a href="https://facebook.com/codevproperty" style="color:#ffffff;text-decoration:none;">@codevproperty</a></div><div style="font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#7f98b0;margin-top:8px;">© 2026 CoDev Property · Sent with warm wishes to our co-development community.</div></td></tr>
</table></td></tr></table></body></html>`
    }],
    // Default Help Center / FAQ content. Super-admin can override it (stored in
    // platform_settings key 'faq'); the public #/faq page falls back to this.
    FAQ_DEFAULT: [
      { id: 'getting-started', t: 'Getting Started', sub: 'New to CoDevProperty? Start here.', qa: [
        [`What is CoDevProperty?`, `<p>CoDevProperty is a property co-development platform that brings three groups together around carefully selected opportunities in Nigeria: <strong>buyers and co-developers</strong> who want to own or invest, <strong>vetted developers</strong> who deliver projects, and <strong>capital</strong> that is structured and released responsibly. Rather than a plain listings board, it is a managed model with verification, documentation and clear information at every step.</p>`],
        [`Is it free to create an account?`, `<p>Yes. Creating an account and browsing verified opportunities is free. You only pay when you choose to reserve a plot or unit, participate in a project, or — if you are a developer — subscribe to a listing or advertising plan.</p>`],
        [`Who is CoDevProperty for?`, `<ul><li><strong>Individuals</strong> who want to own property or invest a structured amount.</li><li><strong>Diaspora buyers</strong> investing in Nigeria from abroad.</li><li><strong>Developers</strong> who want to list projects and raise structured, milestone-governed capital.</li></ul>`],
        [`How do I get started?`, `<ol><li>Create your free account and confirm your email.</li><li>Browse verified listings and Capital City estates.</li><li>Open the Deal Room on anything you like to see the full plan.</li><li>Reserve or participate when you are ready — after your own due diligence.</li></ol>`],
        [`What do I need to create an account?`, `<p>Just your name, a valid email address and a phone number — confirm your email and you're in. Browsing is free from there. You only provide identity and verification details later, when you choose to reserve, participate or list a project.</p>`],
        [`Do I need to be in Nigeria to use CoDevProperty?`, `<p>No. The platform is built for both local and diaspora users. You can browse, qualify, reserve and track a project from anywhere, and pay by card or transfer.</p>`],
      ]},
      { id: 'how-it-works', t: 'How Co-Development Works', sub: 'The model, in plain terms.', qa: [
        [`What is property co-development?`, `<p>Co-development means taking part in a property project alongside others, around a verified opportunity, instead of buying the whole thing outright. Buyers bring intent and participation, developers bring delivery capability, and capital is structured and governed. CoDev connects and oversees all three.</p>`],
        [`How is this different from buying off-plan or a normal listing?`, `<ul><li><strong>Verified first:</strong> opportunities are checked before you ever see them.</li><li><strong>Ring-fenced:</strong> each project sits in its own company (an SPV).</li><li><strong>Milestone-governed:</strong> capital moves as verified work is completed.</li><li><strong>Transparent:</strong> documentation and progress live in one place.</li></ul>`],
        [`What is an SPV, and why does each project have one?`, `<p>An SPV (Special Purpose Vehicle) is a separate company created for a single project. Keeping each development in its own SPV <strong>ring-fences</strong> it, so one project's funds and obligations are kept apart from another's. It is a standard structure serious capital expects.</p>`],
        [`What does "milestone-based funding" mean?`, `<p>Instead of releasing all funds up front, money is released in tranches as independently verified construction or development milestones are reached — typically through an escrow arrangement with a trustee. Capital moves with the work, not ahead of it.</p>`],
        [`What is the Deal Room?`, `<p>The Deal Room is where a qualified participant can unlock the fuller picture of a project — the plan, documentation and terms — so you can make an informed decision before committing.</p>`],
        [`Does CoDevProperty build the properties itself?`, `<p>No. Vetted developers deliver the projects. CoDev's role is to connect the parties, structure and verify the opportunity, and provide oversight and transparency around it.</p>`],
      ]},
      { id: 'buyers', t: 'For Buyers & Co-Developers', sub: 'Browsing, reserving and participating.', qa: [
        [`How do I browse available opportunities?`, `<p>From your dashboard you can browse verified listings and Capital City estates. Each one shows its key details, documentation status and, where available, a progress view. Use filters to narrow by location, type or stage.</p>`],
        [`Can I participate with less than the full price?`, `<p>Where a project is structured for participation, you may be able to enter from a defined share rather than the full purchase price, and grow with the project milestone by milestone. The available structure is shown on each opportunity.</p>`],
        [`How do I reserve a plot or unit?`, `<p>Open the opportunity, review the documents in the Deal Room, then use <strong>Reserve</strong> to begin. You'll confirm your details, agree the terms, and complete payment by card, transfer or voucher. Your reservation and documents are saved to your account.</p>`],
        [`What happens after I reserve?`, `<ul><li>Your allocation and agreement are recorded.</li><li>You receive the relevant documentation for your stage.</li><li>You can track progress and any milestone updates from your account.</li></ul>`],
        [`Can I track a project's progress?`, `<p>Yes. Where a project publishes progress, you can follow milestone updates and movements from your dashboard — part of CoDev's transparency standard.</p>`],
        [`What documents will I receive?`, `<p>This depends on the opportunity and stage, and may include your reservation/allocation record, the participation or sale agreement, and relevant title documentation. Always have your own lawyer review any document before you rely on it.</p>`],
        [`What should I prepare as a buyer?`, `<ul><li>A valid means of identification.</li><li>Your current contact details.</li><li>Clarity on your budget and your objective.</li><li>Your own lawyer and a registered surveyor for independent checks.</li></ul><p>You don't need any of this to browse — only when you decide to reserve or participate.</p>`],
      ]},
      { id: 'developers', t: 'For Developers', sub: 'List a project and raise structured capital.', qa: [
        [`How do I list a project on CoDevProperty?`, `<p>Create a developer account and submit your project for review. You'll provide project details and documentation; the CoDev team verifies before anything is published. Once approved and assigned, your listing goes live to co-developers.</p>`],
        [`What subscription and advertising plans are available?`, `<p>Developers can choose a subscription to list projects and optional advertising to increase visibility. Plans and what each includes are shown on the Developers page, and can be paid by card, transfer or voucher.</p>`],
        [`Is there a commission or fee?`, `<p>Listing, subscription and any success-based commission are set out in your developer agreement and shown before you commit. There are no hidden charges — you see what applies up front.</p>`],
        [`What verification do you require from developers?`, `<p>Verification typically covers your identity and company details, project documentation, and independent legal and technical due diligence on the opportunity itself. This protects co-developers and your own credibility.</p>`],
        [`How does funding reach me as a developer?`, `<p>Through milestone tranches governed by escrow — funds are released as verified work is completed, rather than all at once. This builds trust with co-developers and a verifiable delivery record for you.</p>`],
        [`Can I advertise my project?`, `<p>Yes. Alongside your listing you can take up advertising placements to reach more serious co-developers. Options and pricing are on the Developers page.</p>`],
        [`What documents do I submit to list a project?`, `<p>Typically your company details, the project documentation (plans and scope), evidence of title and any approvals, and information about your team and delivery record. The CoDev team confirms exactly what's required during review before your listing goes live.</p>`],
      ]},
      { id: 'capital-city', t: 'Capital City Estates', sub: 'Verified land estates you can reserve on CoDev.', qa: [
        [`What is Capital City Estates?`, `<p>Capital City Estates is a collection of verified land estates across Nigeria that you can browse and reserve directly on CoDevProperty. Allocation and title handling are coordinated for you.</p>`],
        [`How do I reserve a Capital City plot?`, `<p>Open the estate, review its details, and use <strong>Reserve</strong> — the process is the same as any other opportunity on CoDev, and your reservation is credited and recorded in your account.</p>`],
        [`How often are the estate listings updated?`, `<p>The Capital City catalogue is synchronised regularly, so estates are kept current as they are added or removed. Availability shown is confirmed at the point you reserve.</p>`],
        [`Who handles allocation and title for Capital City plots?`, `<p>Allocation and title documentation are coordinated for you as part of the process. As always, you are encouraged to confirm the documents independently with your own lawyer and surveyor.</p>`],
        [`Are the estate images the actual properties?`, `<p>Estate imagery reflects the source estate. Treat photos as illustrative of the estate rather than a guarantee of a specific plot's exact condition, and verify boundaries on site or via survey before you commit.</p>`],
      ]},
      { id: 'payments', t: 'Payments, Fees & Refunds', sub: 'How you pay, and what to expect.', qa: [
        [`How do I pay on CoDevProperty?`, `<p>You can pay by <strong>card</strong> (processed securely through Paystack), by <strong>bank transfer</strong>, or with a <strong>voucher</strong> where one applies. The available methods are shown at checkout.</p>`],
        [`Is my payment secure?`, `<p>Card payments are handled by Paystack, a regulated payment processor — CoDev does not store your card details. Project funds, where applicable, are governed by escrow and released against verified milestones.</p>`],
        [`Can I pay in stages or by milestone?`, `<p>Where an opportunity is structured that way, yes — participation and project funding can follow milestones. The structure available is shown on each opportunity.</p>`],
        [`What are the fees?`, `<p>Any applicable fees — for a reservation, a developer subscription, or advertising — are shown before you confirm. You always see the amount and what it's for up front.</p>`],
        [`What is the refund policy?`, `<p>Whether and how a payment can be refunded depends on the opportunity, the stage, and the terms you agreed. Review the specific terms before you pay, and reach out to support with any questions. Note that participation is an investment, not a guaranteed-return product.</p>`],
        [`Will I get a receipt or record?`, `<p>Yes. Your payments, reservations and documents are recorded in your account for your reference.</p>`],
      ]},
      { id: 'security', t: 'Verification, Security & Your Protection', sub: 'How opportunities and funds are safeguarded.', qa: [
        [`How do you verify opportunities before listing them?`, `<p>Opportunities are reviewed and admin-verified before they reach you, supported by independent legal and technical assurance on the project and its documentation.</p>`],
        [`What are "assurance documents"?`, `<p>Assurance documents are the key documents for a listing — reviewed by a legal partner before the listing is published, so that what you see has been checked rather than simply asserted.</p>`],
        [`How is my money protected?`, `<p>Through layered structure: a <strong>per-project SPV</strong> ring-fences each development, <strong>escrow with a trustee</strong> holds and releases funds, funds move only against <strong>verified milestones</strong>, and progress is visible to participants.</p>`],
        [`What stops a developer from misusing funds?`, `<p>Because funding is milestone-governed through escrow, money is released only as independently verified work is completed — not handed over in a lump sum — with oversight throughout.</p>`],
        [`Is my personal information kept safe?`, `<p>CoDev collects only what it needs to operate your account and your transactions, and handles it with standard protections. Never share your password, and contact support if you notice anything unusual on your account.</p>`],
        [`Can I verify things independently?`, `<p>Absolutely — and we encourage it. Engage your own Nigerian property lawyer and a registered surveyor, and confirm title, survey and approvals yourself. Independent checks are a feature of doing this properly, not a sign of mistrust.</p>`],
      ]},
      { id: 'diaspora', t: 'Buying from the Diaspora', sub: 'Investing in Nigerian property from abroad.', qa: [
        [`Can I invest from outside Nigeria?`, `<p>Yes. CoDev is designed so you can browse, qualify, reserve, pay and track a project entirely from abroad.</p>`],
        [`How do I pay from abroad?`, `<p>By card through Paystack, and by other methods shown at checkout. You'll receive records of every payment in your account.</p>`],
        [`How do I inspect a property remotely?`, `<p>Rely on documented inspections and the progress reporting available on the project, and arrange an independent local inspection or survey where you want added assurance.</p>`],
        [`How do I protect myself buying from abroad?`, `<ul><li>Appoint independent representation you trust.</li><li>Verify the title <em>before</em> you pay.</li><li>Keep payments controlled and in writing.</li><li>Insist on regular progress reporting.</li></ul><p>Distance is a reason for more diligence, not less.</p>`],
        [`Can someone represent me locally?`, `<p>Yes — appointing your own independent representative (for inspections, documentation and sign-off) is a sensible step, and keeps you in control of the process.</p>`],
      ]},
      { id: 'legal', t: 'Risk, Legal & Compliance', sub: 'The honest, important part.', qa: [
        [`Does CoDevProperty guarantee returns?`, `<p><strong>No.</strong> CoDev does not offer or guarantee any return. Property value, rental income and resale all depend on location, market conditions, costs and execution, and can go down as well as up. Be cautious of anyone — anywhere — who promises guaranteed property returns.</p>`],
        [`What are the risks?`, `<p>Like any property investment, co-development carries real risks: market and price movement, liquidity (you may not be able to exit quickly), cost and execution risk, and regulatory or title risk. Only commit what suits your own objectives and circumstances, after independent advice.</p>`],
        [`Under what law does this operate?`, `<p>Transactions are governed by Nigerian law, and the agreements you enter are binding. This Help Center is general information, not legal advice — obtain your own independent legal advice on any agreement.</p>`],
        [`Do I get legal title?`, `<p>What title you receive, and when, depends on the specific project and stage. Title documentation is provided as part of the process; always confirm its adequacy for the specific land and transaction with your own lawyer.</p>`],
        [`Should I get my own lawyer and surveyor?`, `<p>Yes — strongly recommended for every purchase. An independent property lawyer confirms the documents and their legal effect; a registered surveyor confirms the survey and boundaries. Both are worth it.</p>`],
        [`What is a Certificate of Occupancy (C of O)?`, `<p>A C of O is one form of land title granted by the state government. It is important, but it is not the only document that matters, and its adequacy depends on the land, its history and the transaction. Confirm the title position for any specific listing with a proper title search.</p>`],
        [`Is CoDevProperty a bank or a guaranteed-savings scheme?`, `<p>No. CoDevProperty is a property co-development platform — not a bank, a deposit-taking institution, or a guaranteed-return or "fixed ROI" scheme. You are taking part in real property projects, which carry real risk, rather than depositing money for a promised yield.</p>`],
      ]},
      { id: 'support', t: 'Support & Account Help', sub: 'Getting help and managing your account.', qa: [
        [`How do I contact CoDevProperty?`, `<p>Reach us at <a href="mailto:hello@codevproperty.com">hello@codevproperty.com</a> or by message on Instagram, Facebook or TikTok at <strong>@codevproperty</strong>. We're happy to help with accounts, listings or anything you're unsure about.</p>`],
        [`I can't log in or I forgot my password.`, `<p>Use the "Forgot password" link on the sign-in screen to reset it by email. If you still can't get in, contact support with the email on your account.</p>`],
        [`How do I update my profile or documents?`, `<p>Open your account settings to update your contact details and documents. Developers can update project information from their developer dashboard.</p>`],
        [`How do I report a problem or a suspicious listing?`, `<p>Contact support through the site or @codevproperty with the details, and the team will look into it. Reports help keep the platform trustworthy for everyone.</p>`],
        [`Where can I follow CoDevProperty for updates?`, `<p>Follow <strong>@codevproperty</strong> on Instagram, Facebook and TikTok for new opportunities, education and announcements.</p>`],
      ]},
    ],
    PAYMENT_STATUS: ['due', 'paid'],
    // Admin role-based access control. An admin's `permissions` array grants specific rights.
    PERMISSIONS: [
      ['manage_admins',   'Manage admins & rights', 'Create admins and set what they can do'],
      ['verify_accounts', 'Verify accounts',        'Approve, reject or suspend member accounts'],
      ['manage_listings', 'Manage developments',    'Verify, edit, reject & delete developments and milestones'],
      ['manage_accounts', 'Manage member accounts', 'Add members, change roles, delete accounts'],
      ['legal_review',    'Legal review & due diligence', 'Review listing documents and set verification status'],
    ],
    ADMIN_PRESETS: {
      'Super admin':      ['manage_admins', 'verify_accounts', 'manage_listings', 'manage_accounts', 'legal_review'],
      'Verifier':         ['verify_accounts'],
      'Listings manager': ['manage_listings'],
      'Accounts manager': ['verify_accounts', 'manage_accounts'],
      'Legal partner':    ['legal_review'],
    },
  };
  CFG.ALL_PERMISSIONS = CFG.PERMISSIONS.map(p => p[0]);
  const defaultMilestones = () => CFG.MILESTONE_TEMPLATE.map(m => ({ name: m.name, pct: m.pct, status: 'pending', targetDate: '', releasedDate: '' }));

  // ---- Listing content enforcement (frontend data boundary) ----
  const clipText = (v, n) => (v == null ? '' : String(v)).slice(0, n);
  // summary & title are plain text: collapse line breaks / tabs / runs of whitespace to single spaces
  const plainText = (v, n) => clipText((v == null ? '' : String(v)).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim(), n);
  // Clamp a listing's title/summary/description to the configured limits before it is written.
  const sanitizeListing = (p) => {
    if (!p || typeof p !== 'object') return p;
    const q = Object.assign({}, p);
    if ('title' in q) q.title = plainText(q.title, CFG.LIMITS.TITLE);
    if ('summary' in q) q.summary = plainText(q.summary, CFG.LIMITS.SUMMARY);
    if ('description' in q) q.description = clipText(q.description, CFG.LIMITS.DESCRIPTION);
    return q;
  };

  const SKEY = 'codev_sb_session';
  // Full session (may carry large base64 profile blobs, e.g. a developer brochure up to 5MB) lives in
  // memory for this tab only. The PERSISTED copy is kept lean: storing the brochure in localStorage blew
  // the mobile quota and broke sign-in ("setItem ... exceeded the quota"). Strip base64/oversized strings.
  let memSession = null;
  const leanProfile = (p) => {
    if (!p || typeof p !== 'object') return p;
    const out = {};
    for (const k in p) { const v = p[k];
      if (typeof v === 'string' && (v.slice(0, 5) === 'data:' || v.length > 20000)) continue; // drop base64/huge fields
      out[k] = v; }
    return out;
  };
  const persistSession = (obj) => {
    let str; try { str = JSON.stringify(obj); } catch { return; }
    try { localStorage.setItem(SKEY, str); return; } catch (e) {}
    try { localStorage.removeItem(SKEY); localStorage.setItem(SKEY, str); return; } catch (e) {} // free the old value, retry
    try { sessionStorage.setItem(SKEY, str); } catch (e) {} // last resort: keep sign-in working for this tab
  };
  const getSession = () => {
    if (memSession) return memSession;
    try { const v = localStorage.getItem(SKEY) || sessionStorage.getItem(SKEY); return v ? JSON.parse(v) : null; } catch { return null; }
  };
  const setSession = (s) => {
    if (!s) { memSession = null; try { localStorage.removeItem(SKEY); } catch (e) {} try { sessionStorage.removeItem(SKEY); } catch (e) {} return; }
    memSession = s;                                                      // full, in-memory (this tab)
    persistSession(Object.assign({}, s, { profile: leanProfile(s.profile) })); // lean, durable, never throws
  };
  const token = () => { const s = getSession(); return s && s.access_token; };
  const nowISO = () => new Date().toISOString();

  // ---- low-level Supabase fetch ----
  async function sb(path, { method = 'GET', body, prefer, anon = false } = {}) {
    const isAuth = path.indexOf('/auth/') === 0;          // GoTrue endpoints
    const tk = anon ? null : token();                     // real user JWT, if any
    const headers = { apikey: KEY };
    if (tk) headers.Authorization = 'Bearer ' + tk;       // authenticated request
    else if (!isAuth) headers.Authorization = 'Bearer ' + KEY; // anon REST (publishable ok as bearer); auth endpoints get none
    if (body) headers['Content-Type'] = 'application/json';
    if (prefer) headers.Prefer = prefer;
    const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const txt = await res.text(); let data; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
    if (!res.ok) {
      const emsg = (data && (data.message || data.error_description || data.msg || data.error)) || ('Request failed (' + res.status + ')');
      // Session timeout: an authenticated user request rejected with 401 (expired/invalid JWT).
      // Clear the stale session and signal the app to prompt a fresh sign-in — no raw "JWT expired".
      if (res.status === 401 && tk && !isAuth) {
        setSession(null);
        try { window.dispatchEvent(new CustomEvent('codev:session-expired')); } catch (e) {}
        throw new Error('Your session has expired. Please sign in again.');
      }
      throw new Error(emsg);
    }
    return data;
  }

  // ---- mappers (snake_case DB <-> camelCase app) ----
  const toProp = (r) => ({ id: r.id, ref: r.ref || '', title: r.title, developer: r.developer, location: r.location,
    address: r.address || '', propertyType: r.property_type || '', bedrooms: r.bedrooms || '',
    price: (r.price === 0 || r.price) ? r.price : '',
    items: Array.isArray(r.property_items) ? r.property_items : [],
    units: (r.units === 0 || r.units) ? r.units : '', deliveryDate: r.delivery_date || '',
    summary: r.summary, priceFrom: r.price_from, stage: r.stage, status: r.status,
    sold: !!r.sold, soldAt: r.sold_at || null,
    legalStatus: r.legal_status || 'not_submitted', legalReviewedAt: r.legal_reviewed_at || null,
    submittedBy: r.submitted_by_email, submittedByRole: r.submitted_by_role, createdAt: r.created_at, verifiedAt: r.verified_at,
    assignedTo: r.assigned_to_email || '', assignedToId: r.assigned_to || '', assignedBy: r.assigned_by || '', assignedAt: r.assigned_at || null,
    milestones: Array.isArray(r.milestones) ? r.milestones : [], payments: Array.isArray(r.payments) ? r.payments : [],
    // Full queries return the whole `images` array; lightweight card queries return only `cover` (images->0).
    images: Array.isArray(r.images) ? r.images : (r.cover != null ? [r.cover] : []),
    video: r.video || '' });

  // Card lists only render the cover image, so they fetch every scalar column plus just the first
  // image (cover:images->0) instead of select=* — which would pull every base64 photo of every
  // listing and stall the page. Falls back to select=* if a named column is missing (older schema).
  const PROP_CARD_COLS = 'id,ref,title,developer,location,address,property_type,bedrooms,price,property_items,units,delivery_date,summary,price_from,stage,status,sold,sold_at,legal_status,legal_reviewed_at,submitted_by_email,submitted_by_role,created_at,verified_at,assigned_to_email,assigned_to,assigned_by,assigned_at,milestones,payments,cover:images->0';
  async function propCards(query, opts) {
    try { return (await sb('/rest/v1/properties?' + query + '&select=' + PROP_CARD_COLS, opts)).map(toProp); }
    catch (e) { return (await sb('/rest/v1/properties?' + query + '&select=*', opts)).map(toProp); }
  }

  const toDoc = (r) => ({ id: r.id, propertyId: r.property_id, key: r.doc_key, label: r.doc_label,
    fileData: r.file_data || '', fileName: r.file_name || '', fileType: r.file_type || '',
    status: r.status || 'awaiting', note: r.note || '',
    submittedAt: r.submitted_at || null, reviewedAt: r.reviewed_at || null, reviewedBy: r.reviewed_by || null });

  const toAccess = (r) => ({ id: r.id, propertyId: r.property_id, userId: r.user_id, userEmail: r.user_email, userName: r.user_name,
    status: r.status || 'active', ndaVersion: r.nda_version || '', acknowledgedAt: r.acknowledged_at || null,
    grantedAt: r.granted_at || null, expiresAt: r.expires_at || null, revokedAt: r.revoked_at || null, createdAt: r.created_at || null });
  const toEvent = (r) => ({ id: r.id, propertyId: r.property_id, userId: r.user_id, userEmail: r.user_email, event: r.event, docKey: r.doc_key || '', createdAt: r.created_at || null });
  const toQuery = (r) => ({ id: r.id, propertyId: r.property_id, authorId: r.author_id, authorEmail: r.author_email, authorKind: r.author_kind, body: r.body, status: r.status, createdAt: r.created_at });
  const toReport = (r) => ({ id: r.id, propertyId: r.property_id, version: r.version, scope: r.scope || '', disposition: r.disposition, summary: r.summary || '', conditions: r.conditions || '', issuedAt: r.issued_at, issuedBy: r.issued_by });
  const toTx = (r) => ({ id: r.id, propertyId: r.property_id, userId: r.user_id, userEmail: r.user_email, userName: r.user_name, txType: r.tx_type, status: r.status, amount: r.amount, currency: r.currency, documents: Array.isArray(r.documents) ? r.documents : [], fundingEvidence: r.funding_evidence || '', fundingNote: r.funding_note || '', completionRef: r.completion_ref || '', completionNote: r.completion_note || '', completedAt: r.completed_at, createdAt: r.created_at, unitRef: r.unit_ref || '', payments: Array.isArray(r.payments) ? r.payments : [] });
  const toAcc = (r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, status: r.status, createdAt: r.created_at,
    permissions: Array.isArray(r.permissions) ? r.permissions : [],
    about: r.about || '', website: r.website || '', phone: r.phone || '', brochure: r.brochure || '',
    regNumber: r.reg_number || '', yearEstablished: r.year_established || '', hqAddress: r.hq_address || '',
    companyProfileDoc: r.company_profile_doc || '', cacDoc: r.cac_doc || '', referencesDoc: r.references_doc || '',
    devExtras: Array.isArray(r.dev_extras) ? r.dev_extras : [] });

  // ================= SUPABASE MODE =================
  async function fetchProfile(id) { const r = await sb('/rest/v1/profiles?id=eq.' + id + '&select=*'); return r && r[0] ? toAcc(r[0]) : null; }

  const sbAuth = {
    session: getSession,
    profile: () => { const s = getSession(); return s && s.profile; },
    async signUp({ name, email, password, role }) {
      const d = await sb('/auth/v1/signup', { method: 'POST', anon: true, body: { email, password, data: { name, role } } });
      if (d.access_token) await hydrate(d);
      else if (d.user && !d.access_token) throw new Error('Check your email to confirm, then sign in.');
      return d;
    },
    async signIn({ email, password }) { // password-only (used by the admin console)
      const d = await sb('/auth/v1/token?grant_type=password', { method: 'POST', anon: true, body: { email, password } });
      const sess = await hydrate(d); sess.mfa = { verified: true }; setSession(sess); return sess;
    },
    // Public site = two-step: verify the password (no session persisted), then an emailed code.
    async passwordCheck({ email, password }) { await sb('/auth/v1/token?grant_type=password', { method: 'POST', anon: true, body: { email, password } }); return true; },
    async startSignup({ name, email, password, role }) { return sb('/auth/v1/signup', { method: 'POST', anon: true, body: { email, password, data: { name, role } } }); },
    async sendEmailCode(email) { return sb('/auth/v1/otp', { method: 'POST', anon: true, body: { email, should_create_user: false } }); },
    // Finish account-opening from the signup response when the verification email can't be sent
    // (mailer outage). The account is already created & auto-confirmed by Supabase, so we complete
    // the session rather than stranding the client. Normal email 2FA resumes once mail is restored.
    async completeSignup(d) { if (!d || !d.access_token) return null; const s = await hydrate(d); s.mfa = { method: 'signup', verified: true }; setSession(s); return s; },
    async verifyEmailCode({ email, code }) { const d = await sb('/auth/v1/verify', { method: 'POST', anon: true, body: { email, token: String(code), type: 'email' } }); const s = await hydrate(d); s.mfa = { method: 'email', verified: true }; setSession(s); return s; },
    // Send the role-based welcome email once, after the user completes 2FA (idempotent server-side).
    async welcome() { try { await sb('/rest/v1/rpc/send_welcome_if_needed', { method: 'POST', body: {} }); } catch {} },
    // Password reset via emailed 6-digit code.
    async sendRecovery(email) { return sb('/auth/v1/recover', { method: 'POST', anon: true, body: { email } }); },
    async resetPassword({ email, code, password }) {
      const d = await sb('/auth/v1/verify', { method: 'POST', anon: true, body: { email, token: String(code), type: 'recovery' } });
      const s = await hydrate(d); s.mfa = { method: 'recovery', verified: true }; setSession(s);
      await sb('/auth/v1/user', { method: 'PUT', body: { password } });   // uses the recovery session bearer
      return s;
    },
    async signOut() { try { await sb('/auth/v1/logout', { method: 'POST' }); } catch {} setSession(null); },
    async refreshProfile() { const s = getSession(); if (!s) return null; const p = await fetchProfile(s.user.id); if (p) { s.profile = p; setSession(s); } return p; },
    mfaOk() { const s = getSession(); return !!(s && s.mfa && s.mfa.verified); },
  };
  function aalOf(tok) { try { const p = JSON.parse(atob(tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return p.aal || 'aal1'; } catch { return 'aal1'; } }
  async function hydrate(d) {
    const user = d.user || {}; const sess = { access_token: d.access_token, refresh_token: d.refresh_token, user: { id: user.id, email: user.email }, mfa: { enrolled: false, aal: aalOf(d.access_token || '') } };
    setSession(sess);
    let p = null; for (let i = 0; i < 4 && !p; i++) { try { p = await fetchProfile(user.id); } catch {} if (!p) await new Promise(r => setTimeout(r, 450)); }
    sess.profile = p; setSession(sess); return sess;
  }

  const sbDB = {
    properties: {
      async listPublic() { return propCards('status=eq.verified&order=created_at.desc', { anon: true }); },
      // A few photos per verified listing (cover + interiors) for the landing reel — lean: only the
      // first 3 image slots, not every base64 photo. Falls back to cover-only on older schema.
      async reelImages() {
        const base = 'status=eq.verified&order=created_at.desc&limit=12';
        try { return await sb('/rest/v1/properties?' + base + '&select=id,title,location,sold,img0:images->0,img1:images->1,img2:images->2', { anon: true }); }
        catch (e) { try { return await sb('/rest/v1/properties?' + base + '&select=id,title,location,sold,img0:images->0', { anon: true }); } catch (_) { return []; } }
      },
      async listMine() { const s = getSession(); if (!s) return []; return propCards('submitted_by=eq.' + s.user.id + '&order=created_at.desc'); },
      async listAll() { return (await sb('/rest/v1/properties?order=created_at.desc&select=*')).map(toProp); },
      async byId(id) { const r = await sb('/rest/v1/properties?id=eq.' + id + '&select=*', { anon: true }); return r && r[0] ? toProp(r[0]) : null; },
      async add(p) { p = sanitizeListing(p); const s = getSession();
        // When an admin creates a listing ON BEHALF OF a developer (p.assignTo = {id,email}),
        // attribute ownership to that developer so it shows in their portal (listMine filters on
        // submitted_by) and record the assignment so the developer gets auto-notified.
        const assignTo = (p.assignTo && p.assignTo.id) ? p.assignTo : null;
        const ownerId = assignTo ? assignTo.id : s.user.id;
        const ownerEmail = assignTo ? assignTo.email : s.user.email;
        const ownerRole = assignTo ? 'developer' : ((s.profile && s.profile.role) || p.submittedByRole);
        const row = { title: p.title, developer: p.developer, location: p.location, summary: p.summary, price_from: p.priceFrom, stage: p.stage,
          milestones: p.milestones || defaultMilestones(), payments: p.payments || [],
          submitted_by: ownerId, submitted_by_email: ownerEmail, submitted_by_role: ownerRole };
        const extra = { address: p.address || null, property_type: p.propertyType || null,
          bedrooms: p.bedrooms || null, price: (p.price === '' || p.price == null) ? null : Number(p.price),
          property_items: Array.isArray(p.items) ? p.items : [],
          units: (p.units === '' || p.units == null) ? null : Number(p.units), delivery_date: p.deliveryDate || null,
          ref: p.ref || makeListingRef() }; // unique reference assigned at submission (before admin verification)
        if (assignTo) { extra.assigned_to = assignTo.id; extra.assigned_to_email = assignTo.email;
          extra.assigned_by = (s.user && s.user.email) || null; extra.assigned_at = nowISO(); }
        const withAll = Object.assign({}, row, extra, { images: p.images || [], video: p.video || null });
        let created;
        try { created = await sb('/rest/v1/properties', { method: 'POST', body: withAll, prefer: 'return=representation' }); }
        catch (e) { // Degrade gracefully if the DB is missing newer columns (images / video / address / property_type / units / delivery_date).
          const msg = (e && e.message) || ''; if (!/images|video|address|property_type|units|delivery_date|column|schema cache/i.test(msg)) throw e;
          const body = Object.assign({}, row);
          if (/images/i.test(msg)) CFG.imagesUnavailable = true; else body.images = p.images || [];
          if (/video/i.test(msg)) CFG.videoUnavailable = true; else body.video = p.video || null;
          if (/address|property_type|units|delivery_date|column|schema cache/i.test(msg)) CFG.listingFieldsUnavailable = true; else Object.assign(body, extra);
          created = await sb('/rest/v1/properties', { method: 'POST', body: body, prefer: 'return=representation' }); }
        // Save the full description separately (best-effort) so a missing `description` column
        // — before LISTING-LIMITS.sql is run — can never affect the core insert or other fields.
        if (p.description) { const rid = Array.isArray(created) ? (created[0] && created[0].id) : (created && created.id);
          if (rid) { try { await sb('/rest/v1/properties?id=eq.' + rid, { method: 'PATCH', body: { description: clipText(p.description, CFG.LIMITS.DESCRIPTION) }, prefer: 'return=minimal' }); } catch (e2) {} } }
        return created; },
      async update(id, patch) { const row = {};
        if ('title' in patch) row.title = plainText(patch.title, CFG.LIMITS.TITLE); if ('developer' in patch) row.developer = patch.developer;
        if ('location' in patch) row.location = patch.location; if ('summary' in patch) row.summary = plainText(patch.summary, CFG.LIMITS.SUMMARY);
        if ('priceFrom' in patch) row.price_from = patch.priceFrom; if ('stage' in patch) row.stage = patch.stage;
        if ('status' in patch) row.status = patch.status; if ('verifiedAt' in patch) row.verified_at = patch.verifiedAt;
        if ('milestones' in patch) row.milestones = patch.milestones; if ('payments' in patch) row.payments = patch.payments;
        if ('images' in patch) row.images = patch.images;
        if ('video' in patch) row.video = patch.video || null;
        const newKeys = [];
        if ('description' in patch) { row.description = clipText(patch.description, CFG.LIMITS.DESCRIPTION) || null; newKeys.push('description'); }
        if ('ref' in patch) { row.ref = patch.ref || null; newKeys.push('ref'); }
        if ('address' in patch) { row.address = patch.address || null; newKeys.push('address'); }
        if ('propertyType' in patch) { row.property_type = patch.propertyType || null; newKeys.push('property_type'); }
        if ('bedrooms' in patch) { row.bedrooms = patch.bedrooms || null; newKeys.push('bedrooms'); }
        if ('price' in patch) { row.price = (patch.price === '' || patch.price == null) ? null : Number(patch.price); newKeys.push('price'); }
        if ('items' in patch) { row.property_items = Array.isArray(patch.items) ? patch.items : []; newKeys.push('property_items'); }
        if ('sold' in patch) { row.sold = !!patch.sold; row.sold_at = patch.sold ? nowISO() : null; newKeys.push('sold', 'sold_at'); }
        if ('units' in patch) { row.units = (patch.units === '' || patch.units == null) ? null : Number(patch.units); newKeys.push('units'); }
        if ('deliveryDate' in patch) { row.delivery_date = patch.deliveryDate || null; newKeys.push('delivery_date'); }
        if ('legalStatus' in patch) { row.legal_status = patch.legalStatus; row.legal_reviewed_at = ['cleared','conditionally_cleared'].indexOf(patch.legalStatus)>=0 ? nowISO() : null; }
        // Admin (re)assigns a listing to a developer: move ownership so it appears in the developer's
        // portal, and stamp the assignment so the notify-developer trigger fires.
        if ('assignTo' in patch && patch.assignTo && patch.assignTo.id) { const s2 = getSession();
          row.submitted_by = patch.assignTo.id; row.submitted_by_email = patch.assignTo.email; row.submitted_by_role = 'developer';
          row.assigned_to = patch.assignTo.id; row.assigned_to_email = patch.assignTo.email;
          row.assigned_by = (s2 && s2.user && s2.user.email) || null; row.assigned_at = nowISO();
          newKeys.push('assigned_to','assigned_to_email','assigned_by','assigned_at'); }
        try { return await sb('/rest/v1/properties?id=eq.' + id, { method: 'PATCH', body: row, prefer: 'return=representation' }); }
        catch (e) { // If newer columns aren't migrated yet, save the rest and flag it rather than losing the edit.
          const msg = (e && e.message) || ''; if (!newKeys.length || !/address|property_type|units|delivery_date|column|schema cache/i.test(msg)) throw e;
          CFG.listingFieldsUnavailable = true; newKeys.forEach(k => delete row[k]);
          return sb('/rest/v1/properties?id=eq.' + id, { method: 'PATCH', body: row, prefer: 'return=representation' }); } },
      async setStatus(id, status) { return sbDB.properties.update(id, { status, verifiedAt: status === 'verified' ? nowISO() : null }); },
      // Developer self-service: updates ONLY pricing on a listing they own (via SECURITY DEFINER fn).
      async updatePricing(id, { items, priceFrom }) { return sb('/rest/v1/rpc/dev_update_listing_pricing', { method: 'POST', body: { p_id: id, p_items: Array.isArray(items) ? items : [], p_price_from: (priceFrom === '' || priceFrom == null) ? null : Number(priceFrom) } }); },
      // Developer self-service: full edit of a listing they own — fields + items + prices + schedule (via SECURITY DEFINER fn). Milestones only touched when provided.
      async updateDetails(id, d) { d = d || {}; return sb('/rest/v1/rpc/dev_update_listing_details', { method: 'POST', body: {
        p_id: id,
        p_title: (d.title == null) ? null : plainText(d.title, CFG.LIMITS.TITLE),
        p_location: (d.location == null) ? null : d.location,
        p_address: (d.address == null) ? null : d.address,
        p_summary: (d.summary == null) ? null : plainText(d.summary, CFG.LIMITS.SUMMARY),
        p_description: (d.description == null) ? null : clipText(d.description, CFG.LIMITS.DESCRIPTION),
        p_units: (d.units === '' || d.units == null) ? null : Number(d.units),
        p_delivery_date: (d.deliveryDate == null) ? null : d.deliveryDate,
        p_stage: (d.stage == null) ? null : d.stage,
        p_price_from: (d.priceFrom === '' || d.priceFrom == null) ? null : Number(d.priceFrom),
        p_items: Array.isArray(d.items) ? d.items : null,
        p_images: Array.isArray(d.images) ? d.images : null,
        p_milestones: Array.isArray(d.milestones) ? d.milestones : null,
        p_video: (d.video == null) ? null : d.video
      } }); },
      async remove(id) { return sb('/rest/v1/properties?id=eq.' + id, { method: 'DELETE' }); },
    },
    profiles: {
      async listAll() { return (await sb('/rest/v1/profiles?order=created_at.desc&select=*')).map(toAcc); },
      // Lightweight: just the roles, for home-page counts (avoids pulling every profile's base64 brochure/docs).
      async listRoles() { return (await sb('/rest/v1/profiles?select=role')).map(r => r.role || ''); },
      async byId(id) { return fetchProfile(id); },
      async add({ name, email, role, password }) {
        // Pre-approve this email so the (optional) invitation-only signup gate allows the
        // admin-created account. Best-effort: silently ignored if SIGNUP-GATE.sql isn't installed.
        try { await sb('/rest/v1/rpc/admin_preapprove_signup', { method: 'POST', body: { e: email, nm: name || null, k: (role === 'developer' ? 'developer' : 'buyer') } }); } catch (e) {}
        // Admin creates a real account via signup (does not change the admin's own session).
        return sb('/auth/v1/signup', { method: 'POST', anon: true, body: { email, password, data: { name, role } } });
      },
      async update(id, patch) { return sb('/rest/v1/profiles?id=eq.' + id, { method: 'PATCH', body: patch, prefer: 'return=representation' }); },
      // Admin corrects a registered account holder's sign-in email (auth.users + profile)
      // and optionally re-notifies the new address. Server-side RPC (ACCOUNT-EMAIL-UPDATE.sql),
      // admin-gated — the anon/client key cannot change auth.users directly.
      async updateEmail(id, email, notify) { return sb('/rest/v1/rpc/admin_update_account_email', { method: 'POST', body: { p_user: id, p_email: email, p_notify: notify !== false } }); },
      // Signed-in user edits their OWN profile (developer profile & brochure). A DB guard trigger
      // stops non-admins from changing role/status/permissions, so only safe fields take effect.
      async updateMine(patch) { const s = getSession(); if (!s) throw new Error('Not signed in');
        const LEGACY = ['name', 'about', 'website', 'phone', 'brochure'];
        const EXTRA = ['reg_number', 'year_established', 'hq_address', 'company_profile_doc', 'cac_doc', 'references_doc', 'dev_extras'];
        const pick = (keys) => { const o = {}; keys.forEach(k => { if (k in patch) o[k] = patch[k]; }); return o; };
        const patchTo = (body) => sb('/rest/v1/profiles?id=eq.' + s.user.id, { method: 'PATCH', body, prefer: 'return=representation' });
        let r;
        try { r = await patchTo(pick(LEGACY.concat(EXTRA))); CFG.devAboutUnavailable = false; }
        catch (err) {
          // No disruption: if the "About developer" columns aren't in the DB yet (PROFILE-ABOUT.sql
          // not run), retry with only the long-standing fields so the profile still saves.
          const m = (err && err.message) || '';
          const hasExtra = Object.keys(pick(EXTRA)).length > 0;
          if (hasExtra && /column|schema cache|reg_number|year_established|hq_address|company_profile_doc|cac_doc|references_doc|dev_extras|PGRST|\b40\d\b/i.test(m)) {
            CFG.devAboutUnavailable = true; r = await patchTo(pick(LEGACY));
          } else throw err;
        }
        try { const p = await fetchProfile(s.user.id); if (p) { s.profile = p; setSession(s); } } catch {}
        return r; },
      async remove(id) { return sb('/rest/v1/profiles?id=eq.' + id, { method: 'DELETE' }); },
    },
    interests: {
      // A signed-in member registers interest in a verified development. RLS lets a user insert
      // their own interest; a trigger emails admin (+ developer) — see EXPRESS-INTEREST.sql.
      async add({ propertyId, propertyTitle, developer, message }) { const s = getSession();
        const row = { property_id: propertyId, property_title: propertyTitle || null, developer: developer || null,
          message: message || null, user_id: s.user.id, user_email: s.user.email,
          user_name: (s.profile && s.profile.name) || s.user.email };
        return sb('/rest/v1/interests', { method: 'POST', body: row, prefer: 'return=representation' }); },
      async listAll() { return sb('/rest/v1/interests?order=created_at.desc&select=*'); },
    },
    // Investor / buyer qualification records (Express Interest → qualification → CoDev verification).
    qualifications: {
      async add(q) { const s = getSession();
        const base = { property_id: q.propertyId, property_title: q.propertyTitle || null, developer: q.developer || null,
          user_id: s.user.id, user_email: s.user.email, user_name: (s.profile && s.profile.name) || s.user.email,
          investor_type: q.investorType, unit_type: q.unitType || null, amount_band: q.amountBand, currency: q.currency,
          objective: q.objective, readiness: q.readiness, funding_method: q.fundingMethod, capacity_range: q.capacityRange,
          mortgage_required: !!q.mortgageRequired, source_of_funds: q.sourceOfFunds, declaration: !!q.declaration,
          status: 'qualification_in_progress' };
        // Enriched buyer fields — saved when the columns exist (QUALIFICATION-ENRICH.sql), otherwise
        // the insert retries without them so the qualification always saves (zero disruption).
        const extra = { phone: q.phone || null, country: q.country || null, interest: q.interest || null,
          preferred_location: q.preferredLocation || null, comments: q.comments || null };
        try { return await sb('/rest/v1/qualifications', { method: 'POST', body: Object.assign({}, base, extra), prefer: 'return=representation' }); }
        catch (e) { const m = (e && e.message) || ''; if (!/phone|country|interest|preferred_location|comments|column|schema cache/i.test(m)) throw e;
          return sb('/rest/v1/qualifications', { method: 'POST', body: base, prefer: 'return=representation' }); } },
      async listMine() { const s = getSession(); if (!s) return []; return sb('/rest/v1/qualifications?user_id=eq.' + s.user.id + '&order=created_at.desc&select=*'); },
      async listAll() { return sb('/rest/v1/qualifications?order=created_at.desc&select=*'); },
      async update(id, patch) { return sb('/rest/v1/qualifications?id=eq.' + id, { method: 'PATCH', body: patch, prefer: 'return=representation' }); },
    },
    // Expression of Interest applications (controlled onboarding — pre-account).
    // Public/anon INSERT is allowed by RLS (see EOI-APPLICATIONS.sql); submitting
    // never creates an account. Admins read/update in the console.
    eoi: {
      async add(a) {
        const row = { kind: a.kind, status: 'new',
          full_name: a.fullName || null, email: a.email || null, phone: a.phone || null,
          company: a.company || null, country: a.country || null,
          details: a.details || {}, consent: !!a.consent };
        // anon insert: the applicant has no account yet. Use return=minimal — anon has no SELECT
        // policy, so a representation read-back would be rejected by RLS (and we don't need the row).
        return sb('/rest/v1/eoi_applications', { method: 'POST', anon: true, body: row, prefer: 'return=minimal' });
      },
      async listAll() { return sb('/rest/v1/eoi_applications?order=created_at.desc&select=*'); },
      // Pre-approve an applicant's email in the invitation-only signup gate so they can actually
      // create their account from the invite link. Best-effort (no-op if SIGNUP-GATE.sql absent).
      async preapprove(email, name, kind) { return sb('/rest/v1/rpc/admin_preapprove_signup', { method: 'POST', body: { e: email, nm: name || null, k: (kind === 'developer' ? 'developer' : 'buyer') } }); },
      async update(id, patch) { const s = getSession(); const body = Object.assign({}, patch);
        if (patch.status) { body.reviewed_by = (s && s.user && s.user.id) || null; body.reviewed_at = nowISO(); }
        return sb('/rest/v1/eoi_applications?id=eq.' + id, { method: 'PATCH', body, prefer: 'return=representation' }); },
    },
    // Subscription / advertising / buyer orders (developer-services checkout).
    orders: {
      async add(o) { const s = getSession();
        const row = { ref: o.ref, kind: o.kind, item_id: o.itemId || null, item_name: o.itemName || null,
          billing: o.billing || null, base_amount: o.baseAmount || 0, voucher_code: o.voucherCode || null,
          discount: o.discount || 0, total: o.total || 0, currency: o.currency || 'NGN',
          status: o.status || 'pending', method: o.method || null,
          user_email: (s && s.user && s.user.email) || o.email || null,
          user_id: (s && s.user && s.user.id) || null, meta: o.meta || {} };
        return sb('/rest/v1/codev_orders', { method: 'POST', body: row, prefer: 'return=representation' }); },
      async listMine() { const s = getSession(); if (!s || !s.user) return [];
        return sb('/rest/v1/codev_orders?user_id=eq.' + s.user.id + '&order=created_at.desc&select=*'); },
      async listAll() { return sb('/rest/v1/codev_orders?order=created_at.desc&select=*'); },
      async setStatus(id, status) { return sb('/rest/v1/codev_orders?id=eq.' + id, { method: 'PATCH', body: { status }, prefer: 'return=representation' }); },
    },
    // Admin-curated photos for the landing reel — public read, admin write (codev_reel).
    reel: {
      async list() { try { return await sb('/rest/v1/codev_reel?order=sort.asc,created_at.asc&select=*', { anon: true }); } catch (e) { return []; } },
      async add(photo) { const row = { img: photo.img, title: photo.title || null, location: photo.location || null, href: photo.href || null, sort: photo.sort || 0 }; return sb('/rest/v1/codev_reel', { method: 'POST', body: row, prefer: 'return=representation' }); },
      async remove(id) { return sb('/rest/v1/codev_reel?id=eq.' + id, { method: 'DELETE' }); },
    },
    // Platform settings (super-admin editable). FX rates convert investor amount bands from USD.
    settings: {
      async getFx() { try { const r = await sb('/rest/v1/platform_settings?key=eq.fx&select=value', { anon: true });
        const v = r && r[0] && r[0].value; return (v && typeof v === 'object') ? Object.assign({}, CFG.FX_DEFAULT, v) : Object.assign({}, CFG.FX_DEFAULT); }
        catch (e) { return Object.assign({}, CFG.FX_DEFAULT); } },
      async setFx(rates) { const body = { key: 'fx', value: rates, updated_at: nowISO() };
        return sb('/rest/v1/platform_settings?on_conflict=key', { method: 'POST', body, prefer: 'resolution=merge-duplicates,return=representation' }); },
      // Help Center / FAQ content (public read; super-admin write). Null → the page uses CFG.FAQ_DEFAULT.
      async getFaq() { try { const r = await sb('/rest/v1/platform_settings?key=eq.faq&select=value', { anon: true });
        const v = r && r[0] && r[0].value; return (Array.isArray(v) && v.length) ? v : null; } catch (e) { return null; } },
      async setFaq(data) { const body = { key: 'faq', value: data, updated_at: nowISO() };
        return sb('/rest/v1/platform_settings?on_conflict=key', { method: 'POST', body, prefer: 'resolution=merge-duplicates,return=representation' }); },
      // Marketing campaigns (admin "Campaigns" tab). Null → admin uses CFG.CAMPAIGNS_DEFAULT.
      async getCampaigns() { try { const r = await sb('/rest/v1/platform_settings?key=eq.campaigns&select=value', { anon: true });
        const v = r && r[0] && r[0].value; return (Array.isArray(v) && v.length) ? v : null; } catch (e) { return null; } },
      async setCampaigns(data) { const body = { key: 'campaigns', value: data, updated_at: nowISO() };
        return sb('/rest/v1/platform_settings?on_conflict=key', { method: 'POST', body, prefer: 'resolution=merge-duplicates,return=representation' }); },
    },
    // ---- Assurance & verification documents (see DOCUMENTS.sql) ----
    // Files live in listing_documents (RLS: owner + legal/admin only; anon denied → files
    // never leak). Buyers read the file-free status via the listing_document_status view.
    documents: {
      // Full documents (incl. file_data) — owner / legal / admin, RLS-gated.
      async listForProperty(propertyId) {
        return (await sb('/rest/v1/listing_documents?property_id=eq.' + propertyId + '&order=doc_key&select=*')).map(toDoc); },
      // Every listing's documents, for the legal-partner dashboard.
      async listAll() { return (await sb('/rest/v1/listing_documents?order=property_id&select=*')).map(toDoc); },
      // Public, file-free status checklist (security-definer view; anon-readable).
      async statusForProperty(propertyId) {
        try { return await sb('/rest/v1/listing_document_status?property_id=eq.' + propertyId + '&order=doc_key&select=*', { anon: true }); }
        catch { return []; } },
      // Developer submits / replaces a document (upsert on property_id + doc_key → under_review).
      async submit(propertyId, doc) { const s = getSession();
        const row = { property_id: propertyId, doc_key: doc.key, doc_label: doc.label,
          file_data: doc.fileData || null, file_name: doc.fileName || null, file_type: doc.fileType || null,
          status: 'under_review', note: null, submitted_by: s.user.id, submitted_at: nowISO(),
          reviewed_by: null, reviewed_at: null };
        return sb('/rest/v1/listing_documents?on_conflict=property_id,doc_key', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=representation' }); },
      // Legal / admin sets a review decision.
      async review(id, { status, note }) { const s = getSession();
        const row = { status, note: note || null, reviewed_by: s.user.id, reviewed_at: nowISO() };
        return sb('/rest/v1/listing_documents?id=eq.' + id, { method: 'PATCH', body: row, prefer: 'return=representation' }); },
      async remove(id) { return sb('/rest/v1/listing_documents?id=eq.' + id, { method: 'DELETE' }); },
    },
    // ---- Deal Room (verified-buyer document access; see DEALROOM.sql) ----
    dealroom: {
      async isVerifiedBuyer(propertyId) { const s = getSession(); if (!s) return false;
        try { const r = await sb('/rest/v1/qualifications?property_id=eq.' + propertyId + '&user_id=eq.' + s.user.id + '&status=eq.codev_verified&select=id&limit=1'); return !!(r && r.length); } catch { return false; } },
      async myAccess(propertyId) { const s = getSession(); if (!s) return null;
        const r = await sb('/rest/v1/deal_room_access?property_id=eq.' + propertyId + '&user_id=eq.' + s.user.id + '&select=*&limit=1'); return (r && r[0]) ? toAccess(r[0]) : null; },
      async acknowledge(propertyId, ndaVersion) { const s = getSession();
        const row = { property_id: propertyId, user_id: s.user.id, user_email: s.user.email, user_name: (s.profile && s.profile.name) || s.user.email,
          status: 'active', nda_version: ndaVersion || 'v1', acknowledged_at: nowISO(), granted_at: nowISO() };
        const r = await sb('/rest/v1/deal_room_access?on_conflict=property_id,user_id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=representation' });
        try { await sbDB.dealroom.log(propertyId, 'acknowledged', null); } catch {}
        return (r && r[0]) ? toAccess(r[0]) : null; },
      async clearedDocs(propertyId) { return (await sb('/rest/v1/listing_documents?property_id=eq.' + propertyId + '&status=eq.cleared&order=doc_key&select=*')).map(toDoc); },
      async log(propertyId, event, docKey) { const s = getSession(); if (!s) return;
        try { return await sb('/rest/v1/deal_room_events', { method: 'POST', body: { property_id: propertyId, user_id: s.user.id, user_email: s.user.email, event, doc_key: docKey || null } }); } catch {} },
      async listAccess() { return (await sb('/rest/v1/deal_room_access?order=created_at.desc&select=*')).map(toAccess); },
      async listEvents(propertyId) { return (await sb('/rest/v1/deal_room_events?property_id=eq.' + propertyId + '&order=created_at.desc&select=*')).map(toEvent); },
      async revoke(id) { const s = getSession(); return sb('/rest/v1/deal_room_access?id=eq.' + id, { method: 'PATCH', body: { status: 'revoked', revoked_at: nowISO(), revoked_by: s.user.id }, prefer: 'return=representation' }); },
      async reinstate(id) { return sb('/rest/v1/deal_room_access?id=eq.' + id, { method: 'PATCH', body: { status: 'active', revoked_at: null }, prefer: 'return=representation' }); },
    },
    // ---- Legal queries thread (see TRANSACTIONS.sql) ----
    legalQueries: {
      async list(pid) { return (await sb('/rest/v1/legal_queries?property_id=eq.' + pid + '&order=created_at.asc&select=*')).map(toQuery); },
      async add(pid, body, kind) { const s = getSession(); const row = { property_id: pid, author_id: s.user.id, author_email: s.user.email, author_kind: kind, body, status: 'open' };
        return (await sb('/rest/v1/legal_queries', { method: 'POST', body: row, prefer: 'return=representation' })).map(toQuery)[0]; },
      async resolve(id, resolved) { return sb('/rest/v1/legal_queries?id=eq.' + id, { method: 'PATCH', body: { status: resolved ? 'resolved' : 'open' }, prefer: 'return=representation' }); },
    },
    // ---- Versioned counsel report ----
    legalReports: {
      async list(pid) { return (await sb('/rest/v1/legal_reports?property_id=eq.' + pid + '&order=version.desc&select=*')).map(toReport); },
      async latest(pid) { const r = await sb('/rest/v1/legal_reports?property_id=eq.' + pid + '&order=version.desc&limit=1&select=*'); return (r && r[0]) ? toReport(r[0]) : null; },
      async issue(pid, rep) { const s = getSession(); const latest = await this.latest(pid); const version = (latest ? latest.version : 0) + 1;
        const row = { property_id: pid, version, scope: rep.scope || null, disposition: rep.disposition, summary: rep.summary || null, conditions: rep.conditions || null, issued_by: s.user.id, issued_at: nowISO() };
        return (await sb('/rest/v1/legal_reports', { method: 'POST', body: row, prefer: 'return=representation' })).map(toReport)[0]; },
    },
    // ---- Transactions & completion ----
    transactions: {
      async listAll() { return (await sb('/rest/v1/transactions?order=created_at.desc&select=*')).map(toTx); },
      async listForProperty(pid) { return (await sb('/rest/v1/transactions?property_id=eq.' + pid + '&order=created_at.desc&select=*')).map(toTx); },
      async listMine() { const s = getSession(); if (!s) return []; return (await sb('/rest/v1/transactions?user_id=eq.' + s.user.id + '&order=created_at.desc&select=*')).map(toTx); },
      async listMineForProperty(pid) { const s = getSession(); if (!s) return []; return (await sb('/rest/v1/transactions?property_id=eq.' + pid + '&user_id=eq.' + s.user.id + '&order=created_at.desc&select=*')).map(toTx); },
      async create(tx) { const s = getSession(); const row = { property_id: tx.propertyId, user_id: tx.userId, user_email: tx.userEmail || null, user_name: tx.userName || null,
          tx_type: tx.txType, status: 'initiated', amount: (tx.amount === '' || tx.amount == null) ? null : Number(tx.amount), currency: tx.currency || 'NGN', unit_ref: tx.unitRef || null, created_by: s.user.id };
        return (await sb('/rest/v1/transactions', { method: 'POST', body: row, prefer: 'return=representation' })).map(toTx)[0]; },
      async update(id, patch) { const row = { updated_at: nowISO() };
        if ('status' in patch) row.status = patch.status;
        if ('unitRef' in patch) row.unit_ref = patch.unitRef || null;
        if ('payments' in patch) row.payments = Array.isArray(patch.payments) ? patch.payments : [];
        if ('amount' in patch) row.amount = (patch.amount === '' || patch.amount == null) ? null : Number(patch.amount);
        if ('currency' in patch) row.currency = patch.currency;
        if ('documents' in patch) row.documents = patch.documents;
        if ('fundingEvidence' in patch) row.funding_evidence = patch.fundingEvidence;
        if ('fundingNote' in patch) row.funding_note = patch.fundingNote;
        if ('completionRef' in patch) row.completion_ref = patch.completionRef;
        if ('completionNote' in patch) row.completion_note = patch.completionNote;
        if ('completedAt' in patch) row.completed_at = patch.completedAt;
        return (await sb('/rest/v1/transactions?id=eq.' + id, { method: 'PATCH', body: row, prefer: 'return=representation' })).map(toTx)[0]; },
    },
    // ---- Capital City Estates (reseller storefront; see CAPITAL-CITY.sql) ----
    // cc_estates: public read, admin write. cc_reservations: anon insert, admin read
    // (an email trigger alerts the CoDev team). Falls back to the bundled SEED in
    // capitalcity.js when the tables aren't installed yet, so the tab always renders.
    ccEstates: {
      async listPublic() { try { return await sb('/rest/v1/cc_estates?active=eq.true&order=sort.asc,created_at.asc&select=*', { anon: true }); } catch (e) { return []; } },
      async listAll() { return sb('/rest/v1/cc_estates?order=sort.asc,created_at.asc&select=*'); },
      async add(e) { return sb('/rest/v1/cc_estates', { method: 'POST', body: e, prefer: 'return=representation' }); },
      async update(id, patch) { return sb('/rest/v1/cc_estates?id=eq.' + id, { method: 'PATCH', body: patch, prefer: 'return=representation' }); },
      // Upsert a per-listing admin override keyed by the PropertyTrade ext_id (photo/price/name).
      async upsertByExt(row) { return sb('/rest/v1/cc_estates?on_conflict=ext_id', { method: 'POST', body: row, prefer: 'resolution=merge-duplicates,return=representation' }); },
      async remove(id) { return sb('/rest/v1/cc_estates?id=eq.' + id, { method: 'DELETE' }); },
    },
    ccReservations: {
      async add(r) { return sb('/rest/v1/cc_reservations', { method: 'POST', anon: true, body: r, prefer: 'return=minimal' }); },
      async listAll() { return sb('/rest/v1/cc_reservations?order=created_at.desc&select=*'); },
      async setStatus(id, status) { return sb('/rest/v1/cc_reservations?id=eq.' + id, { method: 'PATCH', body: { status }, prefer: 'return=representation' }); },
    },
  };

  // ================= LOCAL FALLBACK MODE (no keys) =================
  const L = { acc: 'codev_accounts', prop: 'codev_properties', sess: 'codev_session', seed: 'codev_seeded_v1', docs: 'codev_docs', dra: 'codev_dra', dre: 'codev_dre', lq: 'codev_lq', lr: 'codev_lr', tx: 'codev_tx' };
  const rd = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const wr = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const H = (s) => btoa(unescape(encodeURIComponent(s || '')));
  function localSeed() {
    if (rd(L.seed, false)) return;
    wr(L.acc, [{ id: uid(), name: 'Platform Admin', email: 'admin@codevproperty.com', pass: H('admin2026'), role: 'admin', status: 'active', createdAt: nowISO(), permissions: ['manage_admins', 'verify_accounts', 'manage_listings', 'manage_accounts'] }]);
    wr(L.prop, [{ id: uid(), title: 'Ivory Residences', developer: 'Meridian Developments', location: 'Ikoyi, Lagos', summary: '24 curated waterfront-adjacent residences.', priceFrom: 45000000, stage: 'Foundation', status: 'verified', submittedByRole: 'developer', submittedBy: 'dev@meridian.example', createdAt: nowISO() }]);
    wr(L.seed, true);
  }
  const localAuth = {
    session: () => rd(L.sess, null), profile: () => rd(L.sess, null),
    async signUp({ name, email, password, role }) { const list = rd(L.acc, []);
      if (list.some(a => a.email.toLowerCase() === email.toLowerCase())) throw new Error('Email already registered');
      const a = { id: uid(), name, email, role, status: 'active', pass: H(password), createdAt: nowISO() }; list.push(a); wr(L.acc, list);
      wr(L.sess, { id: a.id, name, email, role }); return a; },
    async signIn({ email, password }) { const a = rd(L.acc, []).find(x => x.email.toLowerCase() === email.toLowerCase() && x.pass === H(password));
      if (!a) throw new Error('Invalid email or password'); wr(L.sess, { id: a.id, name: a.name, email: a.email, role: a.role }); return a; },
    async signOut() { localStorage.removeItem(L.sess); },
    async refreshProfile() { return rd(L.sess, null); },
    mfaOk() { return true; }, async listFactors() { return []; }, async welcome() {},
    async sendRecovery() {}, async resetPassword() { throw new Error('Password reset needs the live backend'); },
  };
  const localDB = {
    properties: {
      async listPublic() { return rd(L.prop, []).filter(p => p.status === 'verified'); },
      async reelImages() { return rd(L.prop, []).filter(p => p.status === 'verified').slice(0, 12).map(p => ({ id: p.id, title: p.title, location: p.location, sold: p.sold, img0: (p.images || [])[0] || null, img1: (p.images || [])[1] || null, img2: (p.images || [])[2] || null })); },
      async listMine() { const s = rd(L.sess, null); return s ? rd(L.prop, []).filter(p => (p.submittedBy || '').toLowerCase() === s.email.toLowerCase()) : []; },
      async listAll() { return rd(L.prop, []); },
      async byId(id) { return rd(L.prop, []).find(p => p.id === id); },
      async add(p) { p = sanitizeListing(p); const s = rd(L.sess, null); const list = rd(L.prop, []); const rec = { id: uid(), ref: (p && p.ref) || makeListingRef(), status: 'pending', createdAt: nowISO(), submittedBy: s && s.email, submittedByRole: s && s.role, milestones: defaultMilestones(), payments: [], ...p }; if (!rec.ref) rec.ref = makeListingRef(); list.unshift(rec); wr(L.prop, list); return rec; },
      async update(id, patch) { const list = rd(L.prop, []); const i = list.findIndex(p => p.id === id); if (i < 0) return; list[i] = { ...list[i], ...patch }; wr(L.prop, list); return list[i]; },
      async setStatus(id, status) { return localDB.properties.update(id, { status, verifiedAt: status === 'verified' ? nowISO() : undefined }); },
      async updatePricing(id, { items, priceFrom }) { return localDB.properties.update(id, { items: Array.isArray(items) ? items : [], priceFrom: (priceFrom === '' || priceFrom == null) ? undefined : Number(priceFrom) }); },
      async remove(id) { wr(L.prop, rd(L.prop, []).filter(p => p.id !== id)); },
    },
    profiles: {
      async listAll() { return rd(L.acc, []); },
      async listRoles() { return rd(L.acc, []).map(a => a.role || ''); },
      async byId(id) { return rd(L.acc, []).find(a => a.id === id); },
      async add({ name, email, role, password }) { const list = rd(L.acc, []); if (list.some(a => a.email.toLowerCase() === email.toLowerCase())) throw new Error('Email exists'); const a = { id: uid(), name, email, role, status: 'active', pass: H(password || 'changeme'), createdAt: nowISO() }; list.push(a); wr(L.acc, list); return a; },
      async update(id, patch) { const list = rd(L.acc, []); const i = list.findIndex(a => a.id === id); if (i < 0) return; list[i] = { ...list[i], ...patch }; wr(L.acc, list); return list[i]; },
      async updateEmail(id, email) { const list = rd(L.acc, []); if (list.some(a => a.id !== id && (a.email || '').toLowerCase() === String(email).toLowerCase())) throw new Error('That email is already in use by another account'); const i = list.findIndex(a => a.id === id); if (i < 0) throw new Error('Account not found'); list[i] = { ...list[i], email }; wr(L.acc, list); return list[i]; },
      async updateMine(patch) { const s = rd(L.sess, null); if (!s) throw new Error('Not signed in'); const safe = {}; ['name', 'about', 'website', 'phone', 'brochure', 'reg_number', 'year_established', 'hq_address', 'company_profile_doc', 'cac_doc', 'references_doc', 'dev_extras'].forEach(k => { if (k in patch) safe[k] = patch[k]; }); const list = rd(L.acc, []); const i = list.findIndex(a => a.id === s.id); if (i >= 0) { list[i] = { ...list[i], ...safe }; wr(L.acc, list); } if (safe.name) { s.name = safe.name; wr(L.sess, s); } return list[i]; },
      async remove(id) { wr(L.acc, rd(L.acc, []).filter(a => a.id !== id)); },
    },
    interests: {
      async add(rec) { const list = rd('codev_interests', []); const s = rd(L.sess, null); const r = { id: uid(), createdAt: nowISO(), user_email: s && s.email, user_name: s && s.name, ...rec }; list.unshift(r); wr('codev_interests', list); return r; },
      async listAll() { return rd('codev_interests', []); },
    },
    qualifications: {
      async add(q) { const list = rd('codev_qualifications', []); const s = rd(L.sess, null);
        const r = { id: uid(), created_at: nowISO(), status: 'qualification_in_progress', user_id: s && s.id, user_email: s && s.email, user_name: s && s.name,
          property_id: q.propertyId, property_title: q.propertyTitle, developer: q.developer, investor_type: q.investorType, unit_type: q.unitType,
          amount_band: q.amountBand, currency: q.currency, objective: q.objective, readiness: q.readiness, funding_method: q.fundingMethod,
          capacity_range: q.capacityRange, mortgage_required: !!q.mortgageRequired, source_of_funds: q.sourceOfFunds, declaration: !!q.declaration,
          phone: q.phone || '', country: q.country || '', interest: q.interest || '', preferred_location: q.preferredLocation || '', comments: q.comments || '' };
        list.unshift(r); wr('codev_qualifications', list); return r; },
      async listMine() { const s = rd(L.sess, null); return s ? rd('codev_qualifications', []).filter(q => q.user_id === s.id) : []; },
      async listAll() { return rd('codev_qualifications', []); },
      async update(id, patch) { const list = rd('codev_qualifications', []); const i = list.findIndex(q => q.id === id); if (i < 0) return; list[i] = { ...list[i], ...patch }; wr('codev_qualifications', list); return list[i]; },
    },
    eoi: {
      async add(a) { const list = rd('codev_eoi', []); const r = { id: uid(), ref: 'EOI-' + uid().slice(-6).toUpperCase(), created_at: nowISO(), status: 'new',
          kind: a.kind, full_name: a.fullName || '', email: a.email || '', phone: a.phone || '', company: a.company || '', country: a.country || '', details: a.details || {}, consent: !!a.consent };
        list.unshift(r); wr('codev_eoi', list); return r; },
      async listAll() { return rd('codev_eoi', []); },
      async preapprove() { return true; },
      async update(id, patch) { const list = rd('codev_eoi', []); const i = list.findIndex(x => x.id === id); if (i < 0) return; list[i] = { ...list[i], ...patch, reviewed_at: nowISO() }; wr('codev_eoi', list); return list[i]; },
    },
    orders: {
      async add(o) { const list = rd('codev_orders', []); const s = rd(L.sess, null);
        const r = { id: uid(), created_at: nowISO(), user_email: (s && s.email) || o.email || '', ...o };
        list.unshift(r); wr('codev_orders', list); return r; },
      async listMine() { const s = rd(L.sess, null); const list = rd('codev_orders', []); return s ? list.filter(x => (x.user_email || '') === s.email) : []; },
      async listAll() { return rd('codev_orders', []); },
      async setStatus(id, status) { const list = rd('codev_orders', []); const i = list.findIndex(x => x.id === id); if (i < 0) return; list[i].status = status; wr('codev_orders', list); return list[i]; },
    },
    reel: {
      async list() { return rd('codev_reel', []); },
      async add(photo) { const list = rd('codev_reel', []); const r = { id: uid(), created_at: nowISO(), ...photo }; list.push(r); wr('codev_reel', list); return r; },
      async remove(id) { wr('codev_reel', rd('codev_reel', []).filter(x => x.id !== id)); return true; },
    },
    settings: {
      async getFx() { return Object.assign({}, CFG.FX_DEFAULT, rd('codev_fx', {})); },
      async setFx(rates) { wr('codev_fx', rates); return rates; },
      async getFaq() { const v = rd('codev_faq', null); return (Array.isArray(v) && v.length) ? v : null; },
      async setFaq(data) { wr('codev_faq', data); return data; },
      async getCampaigns() { const v = rd('codev_campaigns', null); return (Array.isArray(v) && v.length) ? v : null; },
      async setCampaigns(data) { wr('codev_campaigns', data); return data; },
    },
    documents: {
      async listForProperty(pid) { return rd(L.docs, []).filter(d => d.propertyId === pid); },
      async listAll() { return rd(L.docs, []); },
      async statusForProperty(pid) { return rd(L.docs, []).filter(d => d.propertyId === pid)
        .map(d => ({ property_id: d.propertyId, doc_key: d.key, doc_label: d.label, status: d.status, reviewed_at: d.reviewedAt })); },
      async submit(pid, doc) { const s = rd(L.sess, null); const list = rd(L.docs, []); const i = list.findIndex(d => d.propertyId === pid && d.key === doc.key);
        const rec = { id: (i >= 0 ? list[i].id : uid()), propertyId: pid, key: doc.key, label: doc.label,
          fileData: doc.fileData || '', fileName: doc.fileName || '', fileType: doc.fileType || '',
          status: 'under_review', note: '', submittedBy: s && s.id, submittedAt: nowISO(), reviewedAt: null, reviewedBy: null };
        if (i >= 0) list[i] = rec; else list.unshift(rec); wr(L.docs, list); return rec; },
      async review(id, { status, note }) { const list = rd(L.docs, []); const i = list.findIndex(d => d.id === id); if (i < 0) return;
        list[i] = { ...list[i], status, note: note || '', reviewedAt: nowISO(), reviewedBy: (rd(L.sess, null) || {}).id }; wr(L.docs, list); return list[i]; },
      async remove(id) { wr(L.docs, rd(L.docs, []).filter(d => d.id !== id)); },
    },
    dealroom: {
      async isVerifiedBuyer(pid) { const s = rd(L.sess, null); if (!s) return false; return rd('codev_qualifications', []).some(q => q.property_id === pid && q.user_id === s.id && q.status === 'codev_verified'); },
      async myAccess(pid) { const s = rd(L.sess, null); if (!s) return null; return rd(L.dra, []).find(a => a.propertyId === pid && a.userId === s.id) || null; },
      async acknowledge(pid, ndaVersion) { const s = rd(L.sess, null); const list = rd(L.dra, []); const i = list.findIndex(a => a.propertyId === pid && a.userId === (s && s.id));
        if (i >= 0 && list[i].status !== 'active') return list[i]; // revoked/expired can't self-reactivate
        const rec = { id: (i >= 0 ? list[i].id : uid()), propertyId: pid, userId: s && s.id, userEmail: s && s.email, userName: s && s.name,
          status: 'active', ndaVersion: ndaVersion || 'v1', acknowledgedAt: nowISO(), grantedAt: (i >= 0 ? list[i].grantedAt : nowISO()), createdAt: (i >= 0 ? list[i].createdAt : nowISO()) };
        if (i >= 0) list[i] = rec; else list.unshift(rec); wr(L.dra, list); await this.log(pid, 'acknowledged', null); return rec; },
      async clearedDocs(pid) { const acc = await this.myAccess(pid); if (!acc || acc.status !== 'active' || !acc.acknowledgedAt) return []; if (!await this.isVerifiedBuyer(pid)) return []; return rd(L.docs, []).filter(d => d.propertyId === pid && d.status === 'cleared'); },
      async log(pid, event, docKey) { const s = rd(L.sess, null); const list = rd(L.dre, []); list.unshift({ id: uid(), propertyId: pid, userId: s && s.id, userEmail: s && s.email, event, docKey: docKey || '', createdAt: nowISO() }); wr(L.dre, list); },
      async listAccess() { return rd(L.dra, []); },
      async listEvents(pid) { return rd(L.dre, []).filter(e => e.propertyId === pid); },
      async revoke(id) { const list = rd(L.dra, []); const i = list.findIndex(a => a.id === id); if (i < 0) return; list[i] = { ...list[i], status: 'revoked', revokedAt: nowISO() }; wr(L.dra, list); return list[i]; },
      async reinstate(id) { const list = rd(L.dra, []); const i = list.findIndex(a => a.id === id); if (i < 0) return; list[i] = { ...list[i], status: 'active', revokedAt: null }; wr(L.dra, list); return list[i]; },
    },
    legalQueries: {
      async list(pid) { return rd(L.lq, []).filter(q => q.propertyId === pid).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))); },
      async add(pid, body, kind) { const s = rd(L.sess, null); const list = rd(L.lq, []); const rec = { id: uid(), propertyId: pid, authorId: s && s.id, authorEmail: s && s.email, authorKind: kind, body, status: 'open', createdAt: nowISO() }; list.push(rec); wr(L.lq, list); return rec; },
      async resolve(id, resolved) { const list = rd(L.lq, []); const i = list.findIndex(q => q.id === id); if (i < 0) return; list[i] = { ...list[i], status: resolved ? 'resolved' : 'open' }; wr(L.lq, list); return list[i]; },
    },
    legalReports: {
      async list(pid) { return rd(L.lr, []).filter(r => r.propertyId === pid).sort((a, b) => b.version - a.version); },
      async latest(pid) { const l = (await this.list(pid)); return l[0] || null; },
      async issue(pid, rep) { const s = rd(L.sess, null); const list = rd(L.lr, []); const latest = list.filter(r => r.propertyId === pid).sort((a, b) => b.version - a.version)[0];
        const rec = { id: uid(), propertyId: pid, version: (latest ? latest.version : 0) + 1, scope: rep.scope || '', disposition: rep.disposition, summary: rep.summary || '', conditions: rep.conditions || '', issuedBy: s && s.id, issuedAt: nowISO() };
        list.unshift(rec); wr(L.lr, list); return rec; },
    },
    transactions: {
      async listAll() { return rd(L.tx, []); },
      async listForProperty(pid) { return rd(L.tx, []).filter(t => t.propertyId === pid); },
      async listMine() { const s = rd(L.sess, null); return s ? rd(L.tx, []).filter(t => t.userId === s.id) : []; },
      async listMineForProperty(pid) { const s = rd(L.sess, null); return s ? rd(L.tx, []).filter(t => t.propertyId === pid && t.userId === s.id) : []; },
      async create(tx) { const s = rd(L.sess, null); const list = rd(L.tx, []); const rec = { id: uid(), propertyId: tx.propertyId, userId: tx.userId, userEmail: tx.userEmail || '', userName: tx.userName || '', txType: tx.txType, status: 'initiated', amount: (tx.amount === '' || tx.amount == null) ? null : Number(tx.amount), currency: tx.currency || 'NGN', documents: [], fundingEvidence: '', fundingNote: '', completionRef: '', completionNote: '', completedAt: null, createdBy: s && s.id, createdAt: nowISO() }; list.unshift(rec); wr(L.tx, list); return rec; },
      async update(id, patch) { const list = rd(L.tx, []); const i = list.findIndex(t => t.id === id); if (i < 0) return; list[i] = { ...list[i], ...patch, updatedAt: nowISO() }; wr(L.tx, list); return list[i]; },
    },
    ccEstates: {
      async listPublic() { return rd('codev_cc_estates', []).filter(e => e.active !== false); },
      async listAll() { return rd('codev_cc_estates', []); },
      async add(e) { const list = rd('codev_cc_estates', []); const r = { id: uid(), created_at: nowISO(), ...e }; list.push(r); wr('codev_cc_estates', list); return r; },
      async update(id, patch) { const list = rd('codev_cc_estates', []); const i = list.findIndex(x => x.id === id); if (i < 0) return; list[i] = { ...list[i], ...patch }; wr('codev_cc_estates', list); return list[i]; },
      async upsertByExt(row) { const list = rd('codev_cc_estates', []); const i = list.findIndex(x => x.ext_id && x.ext_id === row.ext_id); if (i >= 0) { list[i] = { ...list[i], ...row }; } else { list.push({ id: uid(), created_at: nowISO(), ...row }); } wr('codev_cc_estates', list); return row; },
      async remove(id) { wr('codev_cc_estates', rd('codev_cc_estates', []).filter(x => x.id !== id)); },
    },
    ccReservations: {
      async add(r) { const list = rd('codev_cc_res', []); const rec = { id: uid(), created_at: nowISO(), ...r }; list.unshift(rec); wr('codev_cc_res', list); return rec; },
      async listAll() { return rd('codev_cc_res', []); },
      async setStatus(id, status) { const list = rd('codev_cc_res', []); const i = list.findIndex(x => x.id === id); if (i < 0) return; list[i].status = status; wr('codev_cc_res', list); return list[i]; },
    },
  };

  if (!configured) localSeed();
  const auth = configured ? sbAuth : localAuth;
  const db = configured ? sbDB : localDB;

  // Always group thousands with commas (e.g. ₦13,000,000) regardless of the device locale,
  // which toLocaleString() alone does not guarantee on every browser/ICU build.
  const fmtN = (n) => '₦' + Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  // Group an integer with commas, no currency symbol — for prefilling money inputs (e.g. 47687500 -> "47,687,500").
  const grp = (n) => { const s = String(n == null ? '' : n).replace(/[^0-9]/g, ''); return s ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''; };
  // Parse a (possibly comma-formatted) money input back to a plain Number, or '' when empty.
  const parseN = (v) => { const s = String(v == null ? '' : v).replace(/[^0-9.]/g, ''); return s === '' ? '' : Number(s); };
  // Live comma-grouping for any <input data-money> as the user types (caret-preserving). Attached once.
  const _fmtMoneyEl = (el) => { const old = el.value, sel = (el.selectionStart == null ? old.length : el.selectionStart);
    const digits = old.replace(/[^0-9]/g, ''); const f = digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : ''; if (f === old) return;
    el.value = f; try { const before = old.slice(0, sel).replace(/[^0-9]/g, '').length; let pos = 0, cnt = 0;
      while (pos < f.length && cnt < before) { const c = f.charCodeAt(pos); if (c >= 48 && c <= 57) cnt++; pos++; } el.setSelectionRange(pos, pos); } catch (e) {} };
  if (typeof document !== 'undefined') document.addEventListener('input', (e) => { const t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-money') != null) _fmtMoneyEl(t); }, true);
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // Unique, human-readable listing reference — generated once a listing is complete
  // (published/verified) and then kept for the life of the listing. Format: CDV-XXXXXX
  // (unambiguous alphabet, no 0/O/1/I). Each unit is tagged REF-U001, REF-U002, …
  const makeListingRef = () => {
    const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = '';
    const rnd = (window.crypto && crypto.getRandomValues) ? crypto.getRandomValues(new Uint32Array(6)) : null;
    for (let i = 0; i < 6; i++) { const r = rnd ? rnd[i] : Math.floor(Math.random() * 1e9); s += A[r % A.length]; }
    return 'CDV-' + s;
  };
  const unitIds = (ref, count) => {
    const n = Math.max(0, parseInt(count, 10) || 0); const out = [];
    if (!ref) return out;
    for (let i = 1; i <= n; i++) out.push(ref + '-U' + String(i).padStart(3, '0'));
    return out;
  };

  // Bedrooms only apply to residential dwellings; land size only to land types.
  const isResidential = (type) => (CFG.RESIDENTIAL_TYPES || []).indexOf(type) >= 0;
  const isLand = (type) => (CFG.LAND_TYPES || []).indexOf(type) >= 0;
  // Combined listing-type label, e.g. "3 Bedroom Maisonette", "Studio Apartment / Flat", or just the type.
  const propTypeLabel = (p) => {
    const type = (p && p.propertyType) || '';
    const bed = (p && p.bedrooms) || '';
    if (type && bed && isResidential(type)) return bed.replace(/Bedrooms/i, 'Bedroom') + ' ' + type;
    return type;
  };
  // Label for one property item (residential → bedrooms; land → size; else the type).
  const itemLabel = (it) => {
    const t = (it && it.type) || '';
    const u = Number(it && it.units); const us = (u > 0) ? ' · ' + u + ' unit' + (u === 1 ? '' : 's') : '';
    if (isResidential(t) && it.bedrooms) return it.bedrooms.replace(/Bedrooms/i, 'Bedroom') + ' ' + t + us;
    if (isLand(t)) { const parts = []; if (it.landSqm) parts.push(it.landSqm + ' sqm'); if (it.landSqft) parts.push(it.landSqft + ' sqft'); return t + (parts.length ? ' — ' + parts.join(' / ') : '') + us; }
    return t + us;
  };
  // Min/max price across a listing's property items (numbers only).
  const priceRange = (items) => {
    const nums = (items || []).map(i => Number(i && i.price)).filter(n => n > 0);
    if (!nums.length) return null;
    return { min: Math.min.apply(null, nums), max: Math.max.apply(null, nums) };
  };

  // Parse a coordinate string into decimal-degrees {lat,lng} (WGS84). Accepts
  // "6.4281, 3.4219", "6.4281 3.4219", a Google Maps "@6.4281,3.4219,15z" or
  // "?q=6.4281,3.4219" URL, and N/S/E/W suffixes (e.g. "6.4281N, 3.4219E").
  const parseCoords = (raw) => {
    if (!raw) return null;
    let s = String(raw).trim();
    const at = s.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/) || s.match(/[?&]q=(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
    let lat, lng;
    if (at) { lat = parseFloat(at[1]); lng = parseFloat(at[2]); }
    else {
      const parts = s.replace(/[;|]/g, ',').split(/[\s,]+/).filter(Boolean);
      if (parts.length < 2) return null;
      const num = (p) => { const m = String(p).match(/^(-?\d+(?:\.\d+)?)\s*([NSEWnsew])?$/); if (!m) return null; let v = parseFloat(m[1]); const h = (m[2] || '').toUpperCase(); if (h === 'S' || h === 'W') v = -v; return { v, h }; };
      const a = num(parts[0]), b = num(parts[1]); if (!a || !b) return null;
      // honour hemispheres if given; otherwise assume "lat, lng" order
      if (a.h === 'E' || a.h === 'W' || b.h === 'N' || b.h === 'S') { lat = b.v; lng = a.v; } else { lat = a.v; lng = b.v; }
    }
    if (!isFinite(lat) || !isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
    return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  };
  const coordsLabel = (raw) => { const c = parseCoords(raw); return c ? c.lat + ', ' + c.lng : ''; };
  const mapUrl = (raw) => { const c = parseCoords(raw); return c ? 'https://www.google.com/maps?q=' + c.lat + ',' + c.lng : ''; };

  return { CFG, auth, db, fmtN, grp, parseN, esc, now: nowISO, makeListingRef, unitIds, isResidential, isLand, propTypeLabel, itemLabel, priceRange, parseCoords, coordsLabel, mapUrl };
})();
