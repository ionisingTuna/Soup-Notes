export type AiErrorCode = 'setup-offline' | 'download-network' | 'download-http' | 'asset-content' | 'storage-full' | 'storage-unavailable' | 'runtime' | 'worker' | 'timeout' | 'answer' | 'cancelled';
export type AiFailure = { code: AiErrorCode; asset?: string; status?: number };
export class AiError extends Error {
  readonly failure: AiFailure;
  constructor(failure: AiFailure) { super(failure.code); this.failure=failure; }
}
export function storageFailure(error: unknown, asset?: string) {
  return new AiError({ code: error instanceof Error && ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes(error.name) ? 'storage-full' : 'storage-unavailable', asset });
}
export function describeFailure(f: AiFailure, online: boolean) {
  const asset = f.asset ? ` (${f.asset}${f.status ? `, HTTP ${f.status}` : ''})` : '';
  switch (f.code) {
    case 'setup-offline': return 'Saved AI files are unavailable offline. Reconnect and run setup again.';
    case 'download-network': return online ? `Could not reach the AI download server${asset}. Try a different connection or retry later.` : 'Saved AI files are unavailable offline. Reconnect and run setup again.';
    case 'download-http': return `The AI download did not return the expected file${asset}. Retry later.`;
    case 'asset-content': return `The AI file was incomplete or was not the expected format${asset}. Retry setup.`;
    case 'storage-full': return `The browser ran out of allowed storage while saving AI files${asset}. Export your note before clearing any site data.`;
    case 'storage-unavailable': return 'This browser did not let Soup Notes save AI files. Try a regular browser tab outside private browsing.';
    case 'runtime': return 'The AI files downloaded, but the model could not start on this browser or device. Try another browser; your note still works.';
    case 'worker': return 'This browser could not start the local AI worker. Try reloading or opening Soup Notes in a standalone browser.';
    case 'timeout': return 'AI setup or inference took too long. Retry while keeping this app open.';
    default: return 'Local AI could not answer. Your note still works.';
  }
}
