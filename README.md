# HootCAD 🦉

**Design CAD models with code. Preview in real-time. Export to production.**

HootCAD brings scriptable CAD workflows to VS Code and Cursor. Write JSCAD scripts, see instant 3D previews, and export to formats ready for manufacturing.

> Works seamlessly in both VS Code and Cursor IDE

## Why HootCAD?

Traditional CAD tools treat designs as opaque binary files. HootCAD embraces a different philosophy: **design is code, code is design.** This means:

- ✅ **Version control** your designs with meaningful diffs
- ✅ **Parametric designs** that adapt to your specifications
- ✅ **Code review** CAD models like software
- ✅ **Collaborate** with teammates using standard dev workflows
- ✅ **AI-assisted** design with MCP integration for coding agents

## Core Features

🎨 **Live 3D Preview** - Instant WebGL rendering of JSCAD scripts with interactive camera controls

📦 **Multi-Format Export** - Export to STL, OBJ, AMF, DXF, SVG, and more for 3D printing or manufacturing

🔧 **Physics Simulation** - Declare bodies, joints, and motors in the script and run the mechanism in the preview

🤖 **MCP Server** - Optional Model Context Protocol server for AI coding agents (safe math evaluation, CAD guidance)

⚡ **Smart Resolution** - Automatically finds your JSCAD entrypoint (package.json, index.jscad, or active file)

## Installation

Install directly from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=owlprecision.hootcad):

1. Open VS Code or Cursor
2. Press `Ctrl+Shift+P` (`Cmd+Shift+P` on Mac)
3. Type "Extensions: Install Extensions"
4. Search for "HootCAD"
5. Click Install

Or install with one click from the [marketplace page](https://marketplace.visualstudio.com/items?itemName=owlprecision.hootcad).

## Quick Start

**Create your first CAD model in 60 seconds:**

1. Create a new file `cube.jscad`:
   ```javascript
   const { cube } = require('@jscad/modeling').primitives
   
   const main = () => cube({ size: 10 })
   
   module.exports = { main }
   ```

2. Open Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`)

3. Run **HootCAD: Open Preview**

4. Interact with your 3D model:
   - **Drag** to rotate
   - **Scroll** to zoom

5. Export to STL, OBJ, or other formats via **HootCAD: Export**

💡 Check the [examples](https://github.com/owlprecision/hootcad/tree/main/examples) directory for more sample models.

## Physics Simulation

A model can carry its own mechanism. The script declares which solids are physics bodies, how they connect, and which connections are driven by motors — then the preview's **Simulate** button runs exactly that. Declarations never change the geometry, the parameters, or any export; they only tell the preview how the model moves.

### `hootcad/physics`

```javascript
const { part, motor } = require('hootcad/physics')
const { cuboid } = require('@jscad/modeling').primitives
const { translate } = require('@jscad/modeling').transforms

const main = () => {
  const base = part(translate([0, 0, 5], cuboid({ size: [60, 60, 10] })),
                    { name: 'base', fixed: true })
  const arm = part(translate([0, 0, 35], cuboid({ size: [10, 10, 50] })),
                   { name: 'arm' })
  motor({ name: 'shoulder', mount: 'base', drives: 'arm',
          shaft: { at: [0, 0, 10], axis: [0, 1, 0] },
          mode: 'position', target: 0.6 })
  return [base, arm]
}

module.exports = { main }
```

`part(solid, { name, fixed?, density?, friction?, restitution?, collider? })` returns the identical solid. Part names are required and unique.

| Option | Values | Notes |
|--------|--------|-------|
| `name` | string | Required, unique. Joints and the Physics panel refer to bodies by name. |
| `fixed` | boolean, default `false` | Fixed parts never move. |
| `collider` | `box` (default), `hull`, `mesh` | `mesh` matches the exact shape and is for fixed bodies only; use `hull` for a moving part. |
| `density`, `friction`, `restitution` | numbers | Optional physical properties. |

Connections require a unique `name` and two different, earlier part names:

```javascript
hinge({ name, axle: { heldBy, at, axis }, part })
motor({ name, mount, drives, shaft: { at, axis }, mode, target, stiffness?, damping? })
slide({ name, heldBy, part, at, axis, motor?: { mode, target, stiffness?, damping? } })
ball({ name, heldBy, part, at })
bolted({ name, heldBy, part, at? })
```

`heldBy` names the physical holder. `part` names the moving or attached part.
`mount` names the part carrying the motor housing; `drives` names the part turned by its shaft.
`at` is an assembled-model point `[x, y, z]`; `axis` is a nonzero direction in the same coordinates.
Omitting `at` on `bolted` retains the assembled offset between the two parts.

A motor drives its joint along the joint's axis:

| Option | Values | Notes |
|--------|--------|-------|
| `mode` | `position`, `velocity` | Required on `motor`; defaults to `position` on a slide's nested motor. |
| `target` | number | Required. Radians or model units from the designed pose for `position`; radians or units per second for `velocity`. |
| `stiffness`, `damping` | numbers | Optional motor gains. |

**Collection rules.** After `main()` runs, the preview collects the bodies the script actually returns. A declared body that `main()` does not return is not collected, and a joint naming an uncollected body is dropped — both are reported as warnings in the Physics panel rather than failing the render. Solids the script returns without declaring them are shown but not simulated.

**Running it.** Press **Simulate** in the preview. With declarations, the simulation builds exactly the declared bodies, joints, and motors; without declarations, every solid simply drops and settles. The **Physics panel** lists the collected bodies, the joints and their motor settings, and any warnings. While a simulation runs, each motor row in the panel accepts a session override — a new mode and target, or **Release** to stop driving that motor. Overrides are experiments for the current session only: they never write back to the script, and **Reset Simulation** restores the declared settings. The script is always the source of truth.

See [examples/physics-arm.jscad](https://github.com/owlprecision/hootcad/blob/main/examples/physics-arm.jscad): a screw-mounted base, twin shoulder bearings, coupled shoulder journals, a hub and beam, a split fork and tip motor housing, and a wheel with tapered journals. The two motors control arm position and wheel velocity. The fork's separate convex bars retain bearing clearance in collision checks.

## Available Commands

| Command | Description |
|---------|-------------|
| **HootCAD: Open Preview** | Opens a live 3D preview of your JSCAD model |
| **HootCAD: Export** | Export to STL, OBJ, AMF, DXF, SVG, JSON, or X3D |
| **HootCAD: Enable MCP Server** | Enable AI agent integration (optional) |

## AI Agent Integration (Optional)

HootCAD includes an optional **Model Context Protocol (MCP) server** for AI coding agents like GitHub Copilot and Cursor:

**🤖 CAD Guidance** - Get expert design advice for JSCAD, manufacturability, and spatial reasoning

**🧮 Safe Math** - Evaluate dimensional calculations without arbitrary code execution

**🔒 Security-First** - No filesystem access, no eval, no code execution - just safe math operations

Enable via **HootCAD: Enable MCP Server** command when prompted. The extension provides setup instructions for your coding agent.

## Support & Contributing

- **Report Issues**: [GitHub Issues](https://github.com/owlprecision/hootcad/issues)
- **Source Code**: [github.com/owlprecision/hootcad](https://github.com/owlprecision/hootcad)
- **Contributing**: See [CONTRIBUTING.md](https://github.com/owlprecision/hootcad/blob/main/CONTRIBUTING.md)

Development and packaging require Node.js 22. HootCAD requires VS Code/Cursor API compatibility with VS Code 1.101 or newer.

## License

MIT License - see [LICENSE](https://github.com/owlprecision/hootcad/blob/main/LICENSE) file for details
