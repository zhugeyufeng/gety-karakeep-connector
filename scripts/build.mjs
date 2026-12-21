import * as esbuild from 'esbuild';
await esbuild.build({
	entryPoints: ['src/index.ts'],
	outfile: 'dist/main.js',
	bundle: true,
	platform: 'node',
	target: 'es2022',
	format: 'esm',
	sourcemap: true,
	external: ['@gety-ai/connector-sdk'],
	logLevel: 'info',
	legalComments: 'inline',
});
