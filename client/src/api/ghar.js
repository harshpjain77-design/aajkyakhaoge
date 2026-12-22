import { ApiError } from './client';

const BASE = `${(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')}/api/ghar`;
const keyFor = (role) => `ghar_token_${role}`;

export const getToken = (role) => localStorage.getItem(keyFor(role));
export const setToken = (role, token) =>
  token ? localStorage.setItem(keyFor(role), token) : localStorage.removeItem(keyFor(role));

/** role: 'student' | 'provider' | 'ops'. Pass `form` for uploads and `body` for JSON. */
export async function gharFetch(path, { role = 'student', body, form, method } = {}) {
  const token = getToken(role);
  let res;
  try {
    res = await fetch(BASE + path, {
      credentials: 'include', // carries the Swiggy connection cookie
      method: method || (body || form ? 'POST' : 'GET'),
      headers: {
        ...(form ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: form || (body ? JSON.stringify(body) : undefined),
    });
  } catch {
    throw new ApiError('No connection to the server. Check your internet and try again.', 0, {});
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) setToken(role, null);
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong. Please try again.', res.status, data);
  return data;
}

export const photoUrl = (p) => (/^https:/.test(p || '') ? p : p ? `${(import.meta.env.VITE_API_URL || '').replace(/\/$/, '')}${p}` : null);

/** Phone photos are huge; shrinking them first makes uploads quick on hostel Wi-Fi. */
export async function shrinkPhoto(file, maxSide) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const k = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => { canvas.toBlob(r, 'image/jpeg', 0.88); });
    return blob || file;
  } catch {
    return file; // the server still checks it
  }
}
