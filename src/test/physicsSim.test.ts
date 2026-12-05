import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';

suite('Physics Simulation Integration', () => {
	let extensionPath: string;

	suiteSetup(async () => {
		const ext = vscode.extensions.getExtension('owlprecision.hootcad');
		assert.ok(ext, 'Extension should be available');

		if (!ext.isActive) {
			await ext.activate();
		}

		extensionPath = ext.extensionPath;
	});

	test('Preview header should carry the simulate and reset controls', () => {
		const htmlPath = path.join(extensionPath, 'dist', 'webview', 'renderer.html');
		const html = fs.readFileSync(htmlPath, 'utf8');

		assert.ok(html.includes('id="simulate-button"'), 'Header should include the Simulate button');
		assert.ok(html.includes('id="reset-simulation-button"'), 'Header should include the Reset Simulation button');
	});

	test('Bundled renderer should wire the physics simulation', () => {
		const rendererPath = path.join(extensionPath, 'dist', 'webview', 'renderer.js');
		const rendererCode = fs.readFileSync(rendererPath, 'utf8');

		assert.ok(rendererCode.includes('function startSimulation'), 'Renderer should define startSimulation');
		assert.ok(rendererCode.includes('function stopSimulation'), 'Renderer should define stopSimulation');
		assert.ok(rendererCode.includes('function toggleSimulation'), 'Renderer should define toggleSimulation');
		assert.ok(rendererCode.includes('function resetSimulation'), 'Renderer should define resetSimulation');
		assert.ok(rendererCode.includes('createPreviewSimulation'), 'Renderer should build the simulation through physicsSim');
		assert.ok(rendererCode.includes('setFrameCallback'), 'Renderer should step the simulation from the scene frame callback');
	});

	test('Bundled renderer should carry the physics engine and the collider rule', () => {
		const rendererPath = path.join(extensionPath, 'dist', 'webview', 'renderer.js');
		const rendererCode = fs.readFileSync(rendererPath, 'utf8');

		// The Rapier-backed Vectis library bundles into the webview (its
		// world factory rides along), and physicsSim's collider rule with it.
		assert.ok(rendererCode.includes('createPhysicsWorld'), 'Bundle should include the Vectis library');
		assert.ok(rendererCode.includes('function colliderFromPolygons'), 'Bundle should include the bounding-box collider rule');
		assert.ok(rendererCode.includes('function createPreviewSimulation'), 'Bundle should include createPreviewSimulation');
	});

	test('physicsSim source should keep simulation out of the model', () => {
		const sourcePath = path.join(extensionPath, 'src', 'webview', 'physicsSim.js');
		const source = fs.readFileSync(sourcePath, 'utf8');

		assert.ok(source.includes("from '@codecube/vectis'"), 'physicsSim should import Vectis by package name');
		assert.ok(source.includes("kind: 'cuboid'"), 'physicsSim should use cuboid colliders in v1');
		assert.ok(source.includes("type: 'fixed'"), 'physicsSim should add a fixed floor body');
	});

	test('Package should declare the Vectis GitHub dependency', () => {
		const packagePath = path.join(extensionPath, 'package.json');
		const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8'));

		assert.strictEqual(
			pkg.devDependencies['@codecube/vectis'],
			'github:joelmartinez/vectis',
			'Vectis should arrive from its published GitHub repo so CI can resolve it'
		);
		assert.strictEqual(
			pkg.devDependencies['@codecube/photonic-physics'],
			undefined,
			'The physics package no longer comes from the Photonic repo'
		);
	});
});
