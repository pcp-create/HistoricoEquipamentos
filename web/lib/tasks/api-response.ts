/** Task APIs return objects; proxy errors and login pages are not JSON responses. */
export async function readTaskResponse(response: Response, fallback: string) {
  if (response.status === 401 || (response.redirected && /\/login(?:[/?#]|$)/.test(response.url)))
    throw new Error("Sessão expirada. Entre novamente para acessar as tarefas.");
  let body: any;
  try {
    body = await response.json();
  } catch {
    // Never expose an HTML error page or a browser-specific JSON parser error.
  }
  if (!response.ok) {
    if (body && typeof body.error === "string" && body.error.trim())
      throw new Error(body.error);
    if ([408, 504].includes(response.status))
      throw new Error("O servidor excedeu o tempo de resposta das tarefas. Atualize os dados e confira o resultado antes de repetir a ação.");
    throw new Error(`${fallback} O servidor retornou HTTP ${response.status}. Atualize os dados e tente novamente.`);
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new Error("O servidor retornou uma resposta inválida para as tarefas. Atualize os dados e confira o resultado antes de repetir a ação.");
  return body;
}
