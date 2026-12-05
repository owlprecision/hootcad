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

Declare physics with the Vectis companion module while the script builds geometry:

```javascript
const { body, joint } = require('@codecube/vectis/jscad')
const { cuboid, cylinder } = require('@jscad/modeling').primitives
const { translate } = require('@jscad/modeling').transforms

const main = () => {
  const base = body(translate([0, 0, 5], cuboid({ size: [60, 60, 10] })),
                    { name: 'base', type: 'fixed' })
  const arm = body(translate([0, 0, 35], cuboid({ size: [10, 10, 50] })),
                   { name: 'arm' })
  joint({ name: 'shoulder', type: 'revolute', bodies: ['base', 'arm'],
          pivot: [0, 0, 10], axis: [0, 1, 0],
          motor: { mode: 'position', target: 0.6 } })
  return [base, arm]
}

module.exports = { main }
```

`body(geometry, options)` returns the geometry unchanged, so declarations wrap construction inline and `main()` returns the model exactly as before. Options:

| Option | Values | Notes |
|--------|--------|-------|
| `name` | string | Required, unique. Joints and the Physics panel refer to bodies by name. |
| `type` | `dynamic` (default), `fixed`, `kinematic` | Fixed bodies never move; kinematic bodies move only as driven. |
| `collider` | `box` (default), `hull`, `mesh` | `mesh` matches the exact shape and is for fixed bodies only; use `hull` for a moving part. |
| `density`, `friction`, `restitution` | numbers | Optional physical properties. |

`joint(options)` connects two bodies named by earlier `body()` calls:

| Option | Values | Notes |
|--------|--------|-------|
| `name` | string | Optional; joints are auto-named when omitted. |
| `type` | `revolute` (default), `prismatic`, `spherical`, `fixed` | Hinge, slide, ball, or weld. |
| `bodies` | `[nameA, nameB]` | The two body names the joint connects. |
| `pivot` | `[x, y, z]` | The joint's point, in the model's assembled coordinates. Required except for `fixed` joints, where omitting it welds the bodies centre to centre. |
| `axis` | `[x, y, z]` | The hinge or slide direction, in model coordinates. Required for `revolute` and `prismatic` joints. |
| `motor` | object | Revolute and prismatic joints only. See below. |

A motor drives its joint along the joint's axis:

| Option | Values | Notes |
|--------|--------|-------|
| `mode` | `position` (default), `velocity` | Position drives to a target angle or offset and holds it; velocity drives at a steady rate. |
| `target` | number | Required. Radians or model units from the designed pose for `position`; radians or units per second for `velocity`. |
| `stiffness`, `damping` | numbers | Optional motor gains. |

**Collection rules.** After `main()` runs, the preview collects the bodies the script actually returns. A declared body that `main()` does not return is not collected, and a joint naming an uncollected body is dropped — both are reported as warnings in the Physics panel rather than failing the render. Solids the script returns without declaring them are shown but not simulated.

**Running it.** Press **Simulate** in the preview. With declarations, the simulation builds exactly the declared bodies, joints, and motors; without declarations, every solid simply drops and settles. The **Physics panel** lists the collected bodies, the joints and their motor settings, and any warnings. While a simulation runs, each motor row in the panel accepts a session override — a new mode and target, or **Release** to stop driving that motor. Overrides are experiments for the current session only: they never write back to the script, and **Reset Simulation** restores the declared settings. The script is always the source of truth.

See [examples/physics-arm.jscad](https://github.com/owlprecision/hootcad/blob/main/examples/physics-arm.jscad) for a complete working mechanism: a fixed base, an arm lifted by a position motor, and a wheel spun by a velocity motor.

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
