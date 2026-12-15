// The single source of truth for what a listing may be filed under.
// The frontend reads this through GET /api/catalog, so adding a college here is enough.
export const CATEGORIES = [
  { name: 'Classes', desc: 'Textbooks & notes' },
  { name: 'Cars', desc: 'Sales & rides' },
  { name: 'Electronics', desc: 'Laptops, monitors, more' },
  { name: 'Furniture', desc: 'Desks, chairs, futons' },
  { name: 'Sporting Goods', desc: 'Gear & equipment' },
  { name: 'Clothes', desc: 'Closet clear-outs' },
  { name: 'Household', desc: 'Kitchen, decor, dorm' },
  { name: 'Bicycles', desc: 'City & mountain' },
  { name: 'Other', desc: 'Everything else' }
];

export const COLLEGES = [
  { name: 'UVA', state: 'Virginia' },
  { name: 'Virginia Tech', state: 'Virginia' },
  { name: 'JMU', state: 'Virginia' },
  { name: 'GMU', state: 'Virginia' },
  { name: 'Mary Washington', state: 'Virginia' },
  { name: 'Georgetown', state: 'DC' },
  { name: 'American University', state: 'DC' },
  { name: 'University of Maryland', state: 'Maryland' },
  { name: 'Towson', state: 'Maryland' }
];

export const STATES = ['Virginia', 'DC', 'Maryland'];

export const collegeState = (name) => COLLEGES.find((c) => c.name === name)?.state ?? null;
