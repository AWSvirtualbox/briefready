import { PresetId, PresetPillarRule, ProjectPreset } from './types';

const CORE_FIVE_PILLARS: PresetPillarRule[] = [
  {
    key: 'pages_scope',
    label: 'Total Pages / Screens & Scope Boundary',
    description: 'Exact sitemap, screen count, or explicit in-scope vs. out-of-scope boundaries.',
    priority: 'P1',
    categoryLabel: 'Scope & Deadline',
    defaultQuestion:
      'Could you confirm the exact list of pages or screens needed for Phase 1 so we lock the full scope upfront?',
    detectionKeywords: [
      'sitemap',
      'pages total',
      '5 pages',
      '4 pages',
      '3 pages',
      'home, about',
      'landing page only',
      'single page',
      'screens:',
    ],
  },
  {
    key: 'core_features',
    label: 'Core Functional Behavior & Integrations',
    description: 'Concrete user actions, form destinations, workflows, or required third-party integrations.',
    priority: 'P1',
    categoryLabel: 'Scope & Deadline',
    defaultQuestion:
      'For the interactive features mentioned (such as forms or workflows), where should submissions go and what exact user actions must work at launch?',
    detectionKeywords: [
      'send to email',
      'webhook',
      'api endpoint',
      'integration with',
      'submissions go to',
      'connected to',
    ],
  },
  {
    key: 'content_owner',
    label: 'Content, Copy & Brand Asset Ownership',
    description: 'Who supplies logos, photography, copywriting, product data, and brand guidelines.',
    priority: 'P2',
    categoryLabel: 'Content & Ownership',
    defaultQuestion:
      'Will you be supplying the brand logo, copywriting, and photos/assets, or should we scope content creation separately?',
    detectionKeywords: [
      'will provide logo',
      'will supply photos',
      'assets ready',
      'copy is ready',
      'we have branding',
      'brand guidelines attached',
      'i will send text',
    ],
  },
  {
    key: 'deadline',
    label: 'Exact Target Launch Date & Milestones',
    description: 'Concrete calendar launch date or milestone schedule (subjective terms like ASAP do not qualify).',
    priority: 'P1',
    categoryLabel: 'Scope & Deadline',
    defaultQuestion:
      'What exact calendar launch date or milestone timeline are you targeting so we can plan delivery realistically?',
    detectionKeywords: [
      'january',
      'february',
      'march',
      'april',
      'may',
      'june',
      'july',
      'august',
      'september',
      'october',
      'november',
      'december',
      'by 202',
      'deadline is',
      'launch on',
      'weeks from',
    ],
  },
  {
    key: 'definition_of_done',
    label: 'Hosting, Domain & Definition of Done',
    description: 'Deployment hosting credentials, domain ownership, revision limits, and final sign-off criteria.',
    priority: 'P2',
    categoryLabel: 'Content & Ownership',
    defaultQuestion:
      'Do you already own the domain and hosting account, and how many revision rounds / sign-off checks should define final completion?',
    detectionKeywords: [
      'vercel',
      'netlify',
      'aws',
      'godaddy',
      'cloudflare',
      'domain already',
      'hosting account',
      'revision rounds',
      'sign-off',
      'acceptance criteria',
    ],
  },
];

export const PROJECT_PRESETS: Record<PresetId, ProjectPreset> = {
  general: {
    id: 'general',
    name: 'General Project',
    shortLabel: 'General',
    description: 'Audits the 5 universal project pillars: Scope, Features, Content Ownership, Deadline, and Definition of Done.',
    pillars: CORE_FIVE_PILLARS,
  },

  marketing_site: {
    id: 'marketing_site',
    name: 'Marketing Website',
    shortLabel: 'Marketing Site',
    description: 'Tailored for business sites, portfolios, and landing pages—adds visual references and inquiry destination checks.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'visual_references',
        label: 'Visual References & Brand Style',
        description: 'Concrete reference websites, Figma links, or color/typography rules replacing subjective adjectives.',
        priority: 'P3',
        categoryLabel: 'Design & Polish',
        defaultQuestion:
          'Could you share 1–2 reference websites whose visual style matches what you have in mind?',
        detectionKeywords: [
          'figma',
          'reference site',
          'like https://',
          'brand guide',
          'color palette',
          'style guide',
        ],
      },
    ],
  },

  web_app_mvp: {
    id: 'web_app_mvp',
    name: 'Web App / SaaS MVP',
    shortLabel: 'Web App / MVP',
    description: 'Adds technical MVP guardrails: User Roles & Authentication Method, plus Database & Infrastructure Ownership.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'auth_roles',
        label: 'User Roles & Authentication Method',
        description: 'Exact login mechanism (Email/Password, Google OAuth, Magic Link) and role permissions (Admin vs. Member).',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        defaultQuestion:
          'Which user roles are required in v1 (e.g., Admin vs. standard user), and how should users log in (Email/Password, Google OAuth, or Magic Link)?',
        detectionKeywords: [
          'google oauth',
          'magic link',
          'email and password',
          'rbac',
          'admin and user roles',
          'clerk',
          'supabase auth',
          'firebase auth',
        ],
      },
      {
        key: 'data_ownership',
        label: 'Database, API Keys & Account Ownership',
        description: 'Clarifies whose cloud/database/API accounts will host production data and pay recurring usage bills.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Will we deploy the database and third-party APIs under your own cloud accounts, and do you have any data privacy or export requirements?',
        detectionKeywords: [
          'postgres',
          'mongodb',
          'supabase',
          'firebase',
          'our aws account',
          'client cloud',
          'gdpr',
        ],
      },
    ],
  },

  ecommerce: {
    id: 'ecommerce',
    name: 'E-Commerce Store',
    shortLabel: 'E-Commerce',
    description: 'Adds commerce-critical guardrails: Product Catalog Size, Payment Gateway, and Shipping & Fulfillment Rules.',
    pillars: [
      ...CORE_FIVE_PILLARS,
      {
        key: 'catalog_inventory',
        label: 'Product Catalog Size & Inventory Ownership',
        description: 'Number of SKUs/variants at launch and who uploads product descriptions, prices, and stock levels.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Roughly how many products/variants will launch on day one, and will you provide a spreadsheet with prices, descriptions, and stock counts?',
        detectionKeywords: [
          'skus',
          'products total',
          'csv of products',
          'inventory spreadsheet',
          'catalog of',
          'variants',
        ],
      },
      {
        key: 'payment_gateway',
        label: 'Payment Gateway & Tax / Checkout Rules',
        description: 'Specific payment processor (Razorpay, Stripe, UPI, COD) and GST/tax invoice requirements.',
        priority: 'P1',
        categoryLabel: 'Scope & Deadline',
        defaultQuestion:
          'Which payment gateway should we integrate (e.g., Razorpay, Stripe, UPI, Cash on Delivery), and is your merchant account already approved?',
        detectionKeywords: [
          'stripe',
          'razorpay',
          'paypal',
          'cash on delivery',
          'upi',
          'gst invoice',
          'merchant account',
        ],
      },
      {
        key: 'shipping_rules',
        label: 'Shipping Zones & Order Fulfillment Rules',
        description: 'Delivery regions, flat-rate vs. weight-based shipping, or courier API integration.',
        priority: 'P2',
        categoryLabel: 'Content & Ownership',
        defaultQuestion:
          'Which delivery zones and shipping rates apply (flat rate, local pickup, or live courier calculation like Shiprocket)?',
        detectionKeywords: [
          'shiprocket',
          'flat rate shipping',
          'local delivery only',
          'pan india shipping',
          'pickup only',
          'shipping zones',
        ],
      },
    ],
  },
};

export const PRESET_LIST: ProjectPreset[] = Object.values(PROJECT_PRESETS);

export function getPresetById(id: PresetId): ProjectPreset {
  return PROJECT_PRESETS[id] ?? PROJECT_PRESETS.general;
}