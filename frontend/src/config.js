const isLocalHost = () => {
  if (typeof window === 'undefined') return true;
  return ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
};

const isGitHubPages = () => {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.endsWith('.github.io');
};

function resolveApiUrl() {
  if (process.env.REACT_APP_API_URL) {
    return process.env.REACT_APP_API_URL.replace(/\/+$/, '');
  }
  if (isLocalHost()) {
    return 'http://localhost:5000';
  }
  if (isGitHubPages()) {
    return '';
  }
  // On Vercel (or any custom domain hosting both frontend + /api serverless function), use same-origin /api.
  return '/api';
}

const API_URL = resolveApiUrl();

export { isLocalHost, isGitHubPages };
export default API_URL;
