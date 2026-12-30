import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createApi } from './api.js';
import { App } from './App.js';
import { linkErrorMessage } from './auth.js';
import { startScheme } from './scheme.js';
import { createSupabase } from './supabase.js';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

startScheme();

const linkError = linkErrorMessage(window.location.hash);
const supabase = createSupabase(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
);

createRoot(root).render(
  <StrictMode>
    <App
      backend={supabase && { auth: supabase.auth, api: createApi(supabase.db) }}
      linkError={linkError}
    />
  </StrictMode>,
);
