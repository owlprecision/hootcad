/**
 * Physics inspector panel for the HootCAD preview.
 *
 * Lists what the current model's script declared through
 * require('@codecube/vectis/jscad') — the bodies that were collected into
 * the simulation, the joints between them, and each motor's settings — so
 * the sim's makeup is visible without reading code. While a simulation
 * runs, each motor row carries session override controls (a new mode and
 * target, or a release): overrides are experiments for this session only
 * and never write back to the script.
 */

function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) {
		node.className = className;
	}
	if (text !== undefined) {
		node.textContent = text;
	}
	return node;
}

function bodyLine(bodyDecl) {
	const parts = [bodyDecl.type, `${bodyDecl.collider} collider`];
	if (bodyDecl.density !== undefined) {
		parts.push(`density ${bodyDecl.density}`);
	}
	if (bodyDecl.friction !== undefined) {
		parts.push(`friction ${bodyDecl.friction}`);
	}
	if (bodyDecl.restitution !== undefined) {
		parts.push(`restitution ${bodyDecl.restitution}`);
	}
	return parts.join(' · ');
}

function motorLine(motor) {
	const parts = [
		motor.mode === 'velocity' ? `velocity ${motor.target}/s` : `position ${motor.target}`
	];
	if (motor.stiffness !== undefined) {
		parts.push(`stiffness ${motor.stiffness}`);
	}
	if (motor.damping !== undefined) {
		parts.push(`damping ${motor.damping}`);
	}
	return parts.join(' · ');
}

/**
 * Rebuilds the panel for the current model's physics declarations.
 * @param {Object} physics - The declarations payload ({ bodies, joints,
 *   warnings, undeclaredCount }) or null when the script declared nothing.
 * @param {HTMLElement} panel - The #physics-panel element.
 * @param {HTMLElement} content - The #physics-content element.
 * @param {Object} handlers - { isSimulating(), onMotorApply(name, override),
 *   onMotorRelease(name) } supplied by the renderer.
 */
export function updatePhysicsPanel(physics, panel, content, handlers) {
	if (!physics || (physics.bodies.length === 0 && physics.joints.length === 0 && physics.warnings.length === 0)) {
		panel.classList.remove('visible');
		content.innerHTML = '';
		return;
	}
	panel.classList.add('visible');
	content.innerHTML = '';

	content.appendChild(el('div', 'physics-section-title', 'Bodies'));
	if (physics.bodies.length === 0) {
		content.appendChild(el('div', 'physics-detail', 'None collected.'));
	}
	for (const bodyDecl of physics.bodies) {
		const item = el('div', 'physics-item');
		item.appendChild(el('span', 'physics-name', bodyDecl.name));
		item.appendChild(el('span', 'physics-detail', ` — ${bodyLine(bodyDecl)}`));
		content.appendChild(item);
	}
	if (physics.undeclaredCount > 0) {
		content.appendChild(el('div', 'physics-detail',
			`${physics.undeclaredCount} solid(s) not declared — shown, but not simulated.`));
	}

	if (physics.joints.length > 0) {
		content.appendChild(el('div', 'physics-section-title', 'Joints'));
		for (const jointDecl of physics.joints) {
			const item = el('div', 'physics-item');
			item.appendChild(el('span', 'physics-name', jointDecl.name));
			item.appendChild(el('span', 'physics-detail',
				` — ${jointDecl.type}, ${jointDecl.bodies[0]} ↔ ${jointDecl.bodies[1]}`));
			content.appendChild(item);
			if (jointDecl.motor) {
				const motorItem = el('div', 'physics-item physics-motor');
				motorItem.appendChild(el('span', 'physics-detail', `motor: ${motorLine(jointDecl.motor)}`));
				motorItem.appendChild(buildMotorControls(jointDecl, handlers));
				content.appendChild(motorItem);
			}
		}
	}

	for (const warning of physics.warnings) {
		content.appendChild(el('div', 'physics-warning', warning));
	}

	content.appendChild(el('div', 'physics-note',
		'Declarations live in the script. Overrides apply to this session only and never change the script; Reset restores the declared settings. Motor controls are active while a simulation runs.'));
}

function buildMotorControls(jointDecl, handlers) {
	const row = el('div', 'physics-motor-row');
	const running = handlers.isSimulating();

	const modeSelect = document.createElement('select');
	modeSelect.className = 'physics-motor-mode';
	for (const mode of ['position', 'velocity']) {
		const option = document.createElement('option');
		option.value = mode;
		option.textContent = mode;
		if (jointDecl.motor.mode === mode) {
			option.selected = true;
		}
		modeSelect.appendChild(option);
	}
	modeSelect.disabled = !running;

	const targetInput = document.createElement('input');
	targetInput.type = 'number';
	targetInput.step = 'any';
	targetInput.className = 'physics-motor-target';
	targetInput.value = String(jointDecl.motor.target);
	targetInput.disabled = !running;

	const applyButton = el('button', 'physics-motor-apply', 'Apply');
	applyButton.disabled = !running;
	applyButton.addEventListener('click', () => {
		const target = Number(targetInput.value);
		if (Number.isFinite(target)) {
			handlers.onMotorApply(jointDecl.name, { mode: modeSelect.value, target });
		}
	});

	const releaseButton = el('button', 'physics-motor-release', 'Release');
	releaseButton.disabled = !running;
	releaseButton.addEventListener('click', () => {
		handlers.onMotorRelease(jointDecl.name);
	});

	row.appendChild(modeSelect);
	row.appendChild(targetInput);
	row.appendChild(applyButton);
	row.appendChild(releaseButton);
	return row;
}
