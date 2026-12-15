import { CATEGORIES, COLLEGES } from './catalog.js';

const EMAIL = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[a-z]{2,}$/i;
export const MAX_PRICE = 100000;
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const result = (errors, value) => (Object.keys(errors).length ? { errors } : { value });

export function validateListing(body = {}) {
  const errors = {};
  const title = str(body.title);
  const description = str(body.description);
  const category = str(body.category);
  const college = str(body.college);
  const price = Number(body.price);

  if (!title) errors.title = 'Title is required.';
  else if (title.length > 70) errors.title = 'Title must be 70 characters or fewer.';
  if (body.price === '' || body.price == null || !Number.isInteger(price) || price < 0 || price > MAX_PRICE) {
    errors.price = `Price must be a whole number from 0 to ${MAX_PRICE.toLocaleString('en-US')}.`;
  }
  if (!CATEGORIES.some((c) => c.name === category)) errors.category = 'Pick a category from the list.';
  if (!COLLEGES.some((c) => c.name === college)) errors.college = 'Pick a college from the list.';
  if (!description) errors.description = 'Description is required.';
  else if (description.length > 2000) errors.description = 'Description must be 2,000 characters or fewer.';

  return result(errors, { title, price, category, college, description });
}

export function validateSignup(body = {}) {
  const errors = {};
  const email = str(body.email).toLowerCase();
  const name = str(body.name);
  const password = typeof body.password === 'string' ? body.password : '';
  const college = str(body.college) || null;

  if (!EMAIL.test(email) || email.length > 120) errors.email = 'Enter a valid email address.';
  if (!name) errors.name = 'Tell buyers what to call you.';
  else if (name.length > 40) errors.name = 'Name must be 40 characters or fewer.';
  const pwError = passwordProblem(password);
  if (pwError) errors.password = pwError;
  if (college && !COLLEGES.some((c) => c.name === college)) errors.college = 'Pick a college from the list.';

  return result(errors, { email, name, password, college });
}

export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Use at least 8 characters.';
  if (password.length > 200) return 'Password is too long.';
  return null;
}
