import { collegeState } from './catalog.js';
import { hashPassword } from './auth.js';
import crypto from 'node:crypto';

// Example listings for a brand-new, empty database. Only used when SEED_DEMO=true.
export const DEMO_LISTINGS = [
  { title: 'IKEA desk + chair', price: 60, category: 'Furniture', college: 'UVA', description: 'Micke desk and a matching chair, light scuffs but sturdy. Pickup only, near the corner.' },
  { title: 'Orgo textbook, 8th ed', price: 35, category: 'Classes', college: 'JMU', description: 'Used one semester, some highlighting in the first few chapters. Includes access code (unused).' },
  { title: '27" monitor, barely used', price: 90, category: 'Electronics', college: 'GMU', description: 'Dell 1080p monitor, HDMI cable included. Selling because I upgraded to a dual-monitor setup.' },
  { title: 'Trek mountain bike', price: 180, category: 'Bicycles', college: 'Virginia Tech', description: 'Trek Marlin 5, medium frame, new tires this spring. Great for the trails near campus.' },
  { title: 'Mini fridge', price: 40, category: 'Household', college: 'University of Maryland', description: '3.2 cu ft mini fridge, works perfectly, cleaned out and ready to go. Moving out this week.' }
];

export async function seedIfEmpty(db) {
  if (!(await db.isEmpty())) return 0;
  // The demo seller has a random password nobody knows, so the account can't be signed into.
  const user = await db.createUser({
    email: 'demo.seller@lilyqoo.example',
    name: 'Demo seller',
    college: null,
    passwordHash: await hashPassword(crypto.randomBytes(24).toString('hex'))
  }) ?? await db.userByEmail('demo.seller@lilyqoo.example');
  await db.markVerified(user.id);
  for (const l of [...DEMO_LISTINGS].reverse()) await db.create(user.id, l, collegeState(l.college));
  return DEMO_LISTINGS.length;
}
