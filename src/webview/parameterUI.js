/**
 * Keep input elements alive across renders of the same parameter schema.
 * An active range gesture owns its input until pointer capture ends.
 */
export function createParameterUI(parameterPanel, parameterContent, vscode) {
	let schema;
	let controls = [];
	let drag;
	let frame;
	let nextPreview = 0;

	function schedulePreview() {
		if (!drag || drag.request !== undefined || drag.value === drag.sent || frame !== undefined) {
			return;
		}
		frame = requestAnimationFrame(() => {
			frame = undefined;
			drag.sent = drag.value;
			drag.request = ++nextPreview;
			vscode.postMessage({
				...drag.parameter,
				type: 'parameterPreview',
				value: drag.value,
				parameterPreview: drag.request
			});
		});
	}

	function clearDrag() {
		cancelAnimationFrame(frame);
		frame = undefined;
		const previous = drag;
		drag = undefined;
		if (previous?.slider.hasPointerCapture(previous.pointer)) {
			previous.slider.releasePointerCapture(previous.pointer);
		}
	}

	function createSlider(slider, parameter, item, def) {
		slider.type = 'range';
		slider.classList.add('parameter-slider');
		slider.min = def.min ?? 0;
		slider.max = def.max ?? 100;
		slider.step = def.step ?? 1;

		const display = document.createElement('div');
		display.className = 'parameter-value';
		item.append(slider, display);
		const update = () => { display.textContent = slider.value; };

		function move(event) {
			if (drag?.slider !== slider || drag.pointer !== event.pointerId) return;
			const ratio = Math.max(0, Math.min(1, (event.clientX - drag.left) / drag.width));
			const fraction = drag.rtl ? 1 - ratio : ratio;
			slider.valueAsNumber = Number(slider.min) + fraction * (Number(slider.max) - Number(slider.min));
			update();
			drag.value = slider.valueAsNumber;
			schedulePreview();
		}

		slider.addEventListener('pointerdown', event => {
			if (drag || !event.isPrimary || event.button !== 0) return;
			event.preventDefault();
			slider.focus({ preventScroll: true });
			slider.setPointerCapture(event.pointerId);
			const bounds = slider.getBoundingClientRect();
			const style = getComputedStyle(slider);
			// Exclude the padding and half the native thumb at each end.
			const left = bounds.left + parseFloat(style.paddingLeft) + 8;
			const right = bounds.right - parseFloat(style.paddingRight) - 8;
			drag = {
				slider, parameter, pointer: event.pointerId, left, width: Math.max(1, right - left),
				rtl: style.direction === 'rtl', start: slider.valueAsNumber, sent: slider.valueAsNumber
			};
			move(event);
		});
		slider.addEventListener('pointermove', move);
		const finish = event => {
			if (drag?.slider !== slider || drag.pointer !== event.pointerId) return;
			if (event.type === 'pointerup') move(event);
			const { value, start, sent } = drag;
			clearDrag();
			if (value !== start || sent !== start) commit(parameter, value);
		};
		slider.addEventListener('pointerup', finish);
		slider.addEventListener('pointercancel', finish);
		slider.addEventListener('lostpointercapture', finish);

		// The range still handles keyboard and assistive input natively.
		slider.addEventListener('input', update);
		slider.addEventListener('change', () => {
			if (drag?.slider !== slider) commit(parameter, slider.valueAsNumber);
		});
		return next => {
			if (drag?.slider === slider) return;
			slider.value = next;
			update();
		};
	}

	function commit(parameter, value) {
		vscode.postMessage({ ...parameter, type: 'parameterChanged', value });
	}

	function createControl(def, filePath) {
		const item = document.createElement('div');
		item.className = 'parameter-item';
		const label = document.createElement('label');
		const input = document.createElement('input');
		input.className = 'parameter-input';
		const parameter = { filePath, name: def.name };
		const caption = def.caption || def.name;
		parameterContent.appendChild(item);
		if (def.type === 'checkbox') {
			label.className = 'parameter-checkbox-label';
			input.type = 'checkbox';
			input.classList.add('parameter-checkbox');
			label.append(input, ' ' + caption);
			item.appendChild(label);
			input.addEventListener('change', () => commit(parameter, input.checked));
			return value => { input.checked = value; };
		}

		label.className = 'parameter-label';
		label.textContent = caption;
		input.id = 'hootcad-parameter-' + parameterContent.childElementCount;
		label.htmlFor = input.id;
		item.appendChild(label);
		if (def.type === 'slider' || (def.type === 'number' && def.min !== undefined && def.max !== undefined)) {
			return createSlider(input, parameter, item, def);
		}
		input.type = 'text';
		item.appendChild(input);
		input.addEventListener('change', () => {
			const numeric = ['number', 'int', 'float'].includes(def.type);
			commit(parameter, numeric ? parseFloat(input.value) : input.value);
		});
		return value => { input.value = value; };
	}

	return {
		update(parameters) {
			const { definitions = [], values = {}, filePath } = parameters || {};
			const nextSchema = JSON.stringify([filePath, definitions]);
			parameterPanel.classList.toggle('visible', definitions.length > 0);
			if (nextSchema !== schema) {
				clearDrag();
				schema = nextSchema;
				parameterContent.replaceChildren();
				controls = definitions.map(def => createControl(def, filePath));
			}
			definitions.forEach((def, index) => controls[index](values[def.name] ?? def.initial));
		},

		// Both hosts echo the request ID on success or failure. Only one preview
		// runs at a time and the next frame uses the most recent pointer value.
		finishPreview(request) {
			if (!drag || drag.request !== request) return false;
			drag.request = undefined;
			schedulePreview();
			return true;
		}
	};
}
