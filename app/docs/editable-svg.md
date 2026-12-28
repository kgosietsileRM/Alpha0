# Editable SVG import

Use **Import media** or drop a single `.svg` file onto Artist. Supported geometry becomes a draw group with editable vector layers; it is not stored as a raster image. Import is a single undoable operation. Cubic and quadratic Bézier paths retain editable handles; elliptical arcs and rounded shapes are approximated with editable points. Coordinates are centered using the SVG viewBox (or its width and height); SVG viewport scaling is not applied.

This is a deliberately limited first stage. It accepts plain paths, rectangles, circles, ellipses, lines, polylines and polygons, solid hex or named colors, basic opacity, and geometry transforms. Fills and outlines become separate vector layers. Imported outlines use Alpha0's round caps and joins. Compound paths must use the even-odd fill rule. A transformed outline, group opacity, or combined fill and outline with opacity cannot yet be represented faithfully and is rejected.

Gradients, patterns, filters, clipping, masks, text, images, CSS stylesheets, links, references, nested SVG viewports, and other unsupported elements or attributes are rejected with a message instead of silently flattening or omitting them. Imports are limited to 2 MB, 1,000 shapes and 50,000 path points. Files needing unsupported features must be converted to plain paths in another editor first.
