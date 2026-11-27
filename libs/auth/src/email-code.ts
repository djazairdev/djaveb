function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

export function buildSignInCodeEmail(code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error('Expected a six-digit sign-in code');
  const safeCode = escapeHtml(code);
  const text = `Your Djaveb sign-in code is ${code}. It expires in 5 minutes. If you did not request this code, you can ignore this email.`;
  const html = `<main style="font-family:Arial,sans-serif;max-width:520px;margin:32px auto;color:#19231f"><h1>Djaveb sign-in</h1><p>Use this code to sign in:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${safeCode}</p><p>This code expires in 5 minutes. If you did not request it, ignore this email.</p></main>`;
  return { subject: 'Your Djaveb sign-in code', text, html };
}
