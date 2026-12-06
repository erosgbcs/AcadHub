// Test the fallback mechanism
async function apiCall(endpoint, options = {}) {
  // Simulate the current apiCall function
  console.log(`Calling ${endpoint}`);
  // Simulate success
  return { result: 'success' };
}

async function callAIWithFallback(endpoint, options = {}, fallback = {}) {
  // Simulate the fallback mechanism
  const primaryUrl = 'https://primary-api.com/' + endpoint;
  const fallbackUrl = 'https://fallback-api.com/' + fallback.endpoint;
  const fallbackLabel = fallback.label || 'Fallback';
  
  try {
    // Try primary first
    const result = await apiCall(endpoint, options);
    return result;
  } catch (error) {
    console.log(`Primary failed: ${error.message}. Trying fallback...`);
    // Try fallback
    return await apiCall(fallbackUrl, options);
  }
}

// Test it
(async () => {
  try {
    const result = await callAIWithFallback('/api/test', {}, { endpoint: '/api/fallback', label: 'Groq' });
    console.log('Fallback result:', result);
  } catch (err) {
    console.error('Both failed:', err.message);
  }
}

()();