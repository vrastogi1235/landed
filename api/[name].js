// Vercel: one function serves /api/*
import { route } from '../lib/router.js';
export default { fetch: (req) => route(req) };
