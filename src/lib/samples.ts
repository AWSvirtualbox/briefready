import { SampleBrief } from './types';

export const SAMPLE_BRIEFS: SampleBrief[] = [
  {
    id: 'bakery-whatsapp',
    title: 'Local Bakery Website',
    badge: 'Marketing Site',
    presetId: 'marketing_site',
    description: 'Classic 4-sentence WhatsApp message packed with subjective buzzwords and tentative scope.',
    rawText:
      'Hey, need a modern website quickly for my bakery. Keep it simple and clean with a full menu page and contact form. Maybe online orders ASAP if possible. Make sure it works well on mobile phones.',
  },
  {
    id: 'saas-mvp-email',
    title: 'Client Portal MVP',
    badge: 'Web App / MVP',
    presetId: 'web_app_mvp',
    description: 'Founder email requesting a dashboard MVP with missing auth, hosting, and borderline feature creep.',
    rawText:
      'Hi! We want to build a sleek web app for our coaching studio where students can log in, view weekly workout PDFs, and track their attendance. Keep the UX super intuitive and fast. Ideally we should also have automated WhatsApp reminders and maybe a trainer admin panel if time permits. Looking to launch very soon before the next batch starts.',
  },
  {
    id: 'ecommerce-dm',
    title: 'Handmade Apparel Store',
    badge: 'E-Commerce',
    presetId: 'ecommerce',
    description: 'Casual Instagram/WhatsApp DM omitting SKU counts, payment provider approval, and shipping rules.',
    rawText:
      'Hello, I run a handmade cotton kurta brand in Pune and need a clean aesthetic online store ASAP. Customers should be able to browse categories, pick sizes, and buy online easily. Probably need COD and Instagram feed synced on the homepage if not too hard. Please let me know cost and when we can go live.',
  },
];