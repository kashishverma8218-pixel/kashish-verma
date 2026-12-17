export default function handler(
  req: { url?: string; method?: string },
  res: {
    status: (code: number) => any;
    setHeader: (name: string, value: string) => void;
    json: (body: Record<string, unknown>) => any;
  }
) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  return res.status(404).json({
    error:
      'Backend API routes are not hosted on this static frontend deployment. Configure VITE_API_BASE_URL to your deployed standalone Cloud Run media server URL.',
    code: 'API_UNAVAILABLE_ON_STATIC_HOST',
    path: req?.url || '/api',
    method: req?.method || 'GET',
  });
}
