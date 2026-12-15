import { defineConfig, devices } from '@playwright/test';
import { defineBddConfig } from 'playwright-bdd';

const testDir = defineBddConfig({
	features: 'features/**/*.feature',
	// support/fixtures.ts is listed among the steps so bddgen can find the extended
	// test instance that the generated specs must import.
	steps: ['steps/**/*.ts', 'support/fixtures.ts'],
	outputDir: '.features-gen'
});

const DATABASE_URL =
	process.env.DATABASE_URL ?? 'postgres://myuser:mysecretpassword@localhost:5432/mydb';

export default defineConfig({
	testDir,
	timeout: 60_000,
	expect: { timeout: 15_000 },
	fullyParallel: false,
	workers: 1,
	retries: 0,
	reporter: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL: 'http://localhost:5173',
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: [
		{
			name: 'api',
			command: 'cargo run --quiet --manifest-path ../Cargo.toml -p api',
			port: 3000,
			reuseExistingServer: !process.env.CI,
			timeout: 240_000,
			env: { DATABASE_URL }
		},
		{
			name: 'frontend',
			command: 'npm --prefix ../frontend run dev -- --port 5173 --strictPort',
			url: 'http://localhost:5173',
			reuseExistingServer: !process.env.CI,
			timeout: 120_000
		}
	]
});
