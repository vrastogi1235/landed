// Netlify: one function serves /api/*
import { route } from '../../lib/router.js';
export default (req) => route(req);
export const config = { path: '/api/*' };
