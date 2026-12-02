/**
 * Client for the Axum workspace store (`POST /api/workspaces`,
 * `GET /api/workspaces/{slug}`).
 *
 * Requests go to the same origin under `/api`; the Vite dev and preview servers
 * forward that prefix to the API (see `vite.config.ts`). That keeps the browser
 * free of cross-origin requests, which the API does not answer.
 */

import { MAX_WORKSPACE_BYTES, parseWorkspace, type Workspace } from './state';

export const WORKSPACES_ENDPOINT = '/api/workspaces';

/** Query parameter used by share links, e.g. `/?workspace=AbCdEf12`. */
export const WORKSPACE_QUERY_PARAM = 'workspace';

const SLUG_PATTERN = /^[A-Za-z0-9_-]{8}$/;

export class WorkspaceApiError extends Error {
	/** HTTP status of the failed response, or `null` when the API was unreachable. */
	status: number | null;

	constructor(message: string, status: number | null = null) {
		super(message);
		this.name = 'WorkspaceApiError';
		this.status = status;
	}
}

/** Slugs are minted by the API as eight URL-safe characters. */
export function isWorkspaceSlug(value: string): boolean {
	return SLUG_PATTERN.test(value);
}

/** Builds the link that reopens a saved workspace on this deployment. */
export function buildShareUrl(baseUrl: string, slug: string): string {
	const url = new URL(baseUrl);
	url.searchParams.set(WORKSPACE_QUERY_PARAM, slug);
	return url.toString();
}

/** Stores the workspace and returns the slug the API minted for it. */
export async function saveWorkspace(
	workspace: Workspace,
	endpoint: string = WORKSPACES_ENDPOINT
): Promise<string> {
	const payload = JSON.stringify(workspace);
	const size = new TextEncoder().encode(payload).byteLength;
	if (size > MAX_WORKSPACE_BYTES) {
		throw new WorkspaceApiError(
			`Przestrzeń robocza jest za duża (${size} B, limit ${MAX_WORKSPACE_BYTES} B).`
		);
	}

	const response = await request(endpoint, {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: payload
	});

	if (!response.ok) {
		throw new WorkspaceApiError(
			`Zapis przestrzeni roboczej nie powiódł się (HTTP ${response.status}).`,
			response.status
		);
	}

	const body: unknown = await readJson(response);
	const slug = isRecord(body) && typeof body.slug === 'string' ? body.slug : null;

	if (slug === null || !isWorkspaceSlug(slug)) {
		throw new WorkspaceApiError('Serwer nie zwrócił poprawnego identyfikatora przestrzeni.');
	}

	return slug;
}

/** Reads a workspace by slug and validates its payload before returning it. */
export async function loadWorkspace(
	slug: string,
	endpoint: string = WORKSPACES_ENDPOINT
): Promise<Workspace> {
	if (!isWorkspaceSlug(slug)) {
		throw new WorkspaceApiError('Identyfikator przestrzeni roboczej jest nieprawidłowy.');
	}

	const response = await request(`${endpoint}/${encodeURIComponent(slug)}`);

	if (response.status === 404) {
		throw new WorkspaceApiError('Nie znaleziono przestrzeni roboczej pod tym linkiem.', 404);
	}
	if (!response.ok) {
		throw new WorkspaceApiError(
			`Odczyt przestrzeni roboczej nie powiódł się (HTTP ${response.status}).`,
			response.status
		);
	}

	const text = await response.text();
	const size = new TextEncoder().encode(text).byteLength;
	if (size > MAX_WORKSPACE_BYTES) {
		throw new WorkspaceApiError('Zapisana przestrzeń robocza przekracza dopuszczalny rozmiar.');
	}

	let payload: unknown;
	try {
		payload = JSON.parse(text);
	} catch {
		throw new WorkspaceApiError('Zapisana przestrzeń robocza nie jest poprawnym JSON-em.');
	}

	const workspace = parseWorkspace(payload);
	if (!workspace) {
		throw new WorkspaceApiError('Zapisana przestrzeń robocza ma nieobsługiwany format.');
	}

	return workspace;
}

/** Wraps transport failures so callers only handle `WorkspaceApiError`. */
async function request(url: string, init?: RequestInit): Promise<Response> {
	try {
		return await fetch(url, init);
	} catch {
		throw new WorkspaceApiError(
			'Brak połączenia z API przestrzeni roboczych. Sprawdź, czy serwer działa.'
		);
	}
}

async function readJson(response: Response): Promise<unknown> {
	try {
		return await response.json();
	} catch {
		return null;
	}
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
