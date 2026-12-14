import { describe, it, expect } from 'vitest';
import { nextDrawingPoint } from '../../../app/features/reports/drawing-point-number';
import { render as renderEvs } from '../../src/modules/pdf/templates/reports/evs';
import { drawings as renderReferenceDrawings } from '../../src/modules/pdf/templates/reports/reference-layout';
import type { PdfReport } from '../../src/modules/pdf/templates/reports/layout';
import {
  drawingDataSchema,
  drawingSvg,
  drawingPointLabel,
  drawingPointLabelRadius,
  positionDrawingPointLabel,
  newDrawingData,
  nextPointNumber,
  snapPosition,
  constrainPosition,
  hitElement,
  moveElement,
  transformDrawingElement,
  moveHatchCorner,
  transformHatch,
  triangleHatchSegments,
  type DrawingElement,
  removePointFromDrawings,
} from '@weldcosta/shared';
describe('Technical drawing geometry and safe rendering', () => {
  it('returns to point 6 after removing 6 to 10 and reuses a retained point with its data', () => {
    const points = Array.from({ length: 10 }, (_, i) => ({
      id: `point-${i + 1}`,
      number: String(i + 1),
      data: { acceptable: true },
    }));
    const drawing = (marked: typeof points) => ({
      data: {
        ...newDrawingData(),
        elements: marked.map((point, i) => ({
          id: `mark-${point.id}`,
          type: 'point' as const,
          reportPointId: point.id,
          x: 100 + i * 20,
          y: 100,
        })),
      },
    });
    const retained = points.slice(0, 5);
    const sheets = [drawing(retained)];
    expect(nextDrawingPoint(points, [drawing(points)]).number).toBe('11');
    expect(nextDrawingPoint(retained, sheets)).toEqual({ number: '6', point: undefined });
    expect(nextDrawingPoint(points, sheets).point).toBe(points[5]);
    expect(nextDrawingPoint(points, [...sheets, drawing(points.slice(5, 6))]).point).toBe(
      points[6],
    );
    expect(
      nextDrawingPoint([...retained, points[9]!], [...sheets, drawing(points.slice(-1))]).number,
    ).toBe('6');
  });

  it('keeps the numbering prefix and zeros and skips independent marks', () => {
    const point = { clientId: 'local', number: 'S-09' };
    const data = newDrawingData();
    data.elements = [
      { id: 'a', type: 'point', reportPointId: point.clientId, x: 100, y: 100 },
      { id: 'b', type: 'marker', number: 's-10', x: 150, y: 100 },
    ];
    expect(nextDrawingPoint([], []).number).toBe('1');
    expect(nextDrawingPoint([point], [{ data }]).number).toBe('S-11');
  });

  it('positions only the point number, persists its position and uses it in SVG/PDF without editing guides', () => {
    const point: DrawingElement = { id: 'p', type: 'point', reportPointId: 'key', x: 500, y: 400 };
    const above = positionDrawingPointLabel(point, { x: 500, y: 372 });
    const data = drawingDataSchema.parse({ ...newDrawingData(), grid: 'none', elements: [above] });
    expect(data.elements[0]).toMatchObject({
      x: 500,
      y: 400,
      labelX: 500,
      labelY: 372,
      labelPosition: 'custom',
      reportPointId: 'key',
    });
    const label = drawingPointLabel(above, '02');
    expect(label).toMatchObject({ x: 500, y: 378, anchor: 'middle', left: 489 });
    expect(
      hitElement(data.elements, { x: 500, y: 371 }, 2, [{ id: 'key', number: '02' }])?.id,
    ).toBe('p');
    const svg = drawingSvg(data, [{ id: 'key', number: '02' }]);
    expect(svg).toContain('<circle cx="500" cy="400" r="5"');
    expect(svg).toContain('<text x="500" y="378" text-anchor="middle"');
    expect(svg).not.toContain('data-point-label-guide');
    expect(drawingSvg(data, [], { pointLabelControl: { point, label: label.center } })).toContain(
      'data-point-label-guide',
    );
    const moved = moveElement(above, 10, 20);
    expect(moved).toMatchObject({
      x: 510,
      y: 420,
      labelX: 510,
      labelY: 392,
      labelPosition: 'custom',
    });
    expect(drawingPointLabel(moved as typeof above, '02').center).toEqual({ x: 510, y: 392 });
  });
  it('keeps the number near its dot, supports independent markers and preserves placement when retaining a removed point', () => {
    const point: DrawingElement = { id: 'p', type: 'point', reportPointId: 'key', x: 500, y: 400 };
    const far = positionDrawingPointLabel(point, { x: 1000, y: 0 });
    expect(Math.hypot(far.labelX! - point.x, far.labelY! - point.y)).toBeCloseTo(
      drawingPointLabelRadius,
    );
    const kept = removePointFromDrawings(
      [{ data: { ...newDrawingData(), elements: [far] } }],
      { id: 'key', number: '02' },
      true,
    )[0]!.data.elements[0]!;
    expect(kept).toMatchObject({
      type: 'marker',
      number: '02',
      labelPosition: 'custom',
      labelX: far.labelX,
      labelY: far.labelY,
    });
    if (kept.type !== 'marker') throw new Error('Expected independent marker');
    expect(drawingPointLabel(kept, kept.number)).toEqual(drawingPointLabel(far, '02'));
    const edge = positionDrawingPointLabel({ ...point, x: 5, y: 5 }, { x: -20, y: -20 });
    expect(drawingDataSchema.safeParse({ ...newDrawingData(), elements: [edge] }).success).toBe(
      true,
    );
    const label = drawingPointLabel(edge, '01');
    expect(label.left).toBeGreaterThanOrEqual(4);
    expect(label.y).toBeGreaterThanOrEqual(18);
  });
  it('renders dense thin hatching with selectable direction and small preview-only corner handles', () => {
    const corners = [
      { x: 100, y: 100 },
      { x: 240, y: 100 },
      { x: 100, y: 240 },
    ];
    const dense = triangleHatchSegments(corners, 4, 90);
    expect(dense.length).toBeGreaterThan(triangleHatchSegments(corners, 8, 90).length * 1.8);
    expect(triangleHatchSegments(corners, 2, 90).length).toBeGreaterThan(dense.length);
    expect(dense.length).toBeGreaterThan(triangleHatchSegments(corners, 18, 90).length);
    for (const segment of dense) expect(segment.a.x).toBeCloseTo(segment.b.x);
    for (const segment of triangleHatchSegments(corners, 8, 0))
      expect(segment.a.y).toBeCloseTo(segment.b.y);
    const element: DrawingElement = {
      id: 'hatch',
      type: 'polyline',
      points: [...corners, corners[0]!],
      strokeWidth: 1.2,
      hatch: { spacing: 4, angle: 90 },
    };
    const data = { ...newDrawingData(), elements: [element] };
    expect(drawingDataSchema.safeParse(data).success).toBe(true);
    const plain = drawingSvg(data, []);
    expect(plain).toContain('stroke-width="0.54"');
    expect(plain).not.toContain('data-construction-corner');
    const preview = drawingSvg(data, [], {
      selectedId: 'hatch',
      constructionCorners: corners.slice(0, 2),
    });
    expect(preview.match(/data-construction-corner/g)).toHaveLength(2);
    expect(preview).toContain('r="3"');
    expect(preview).toContain('r="4"');
    expect(preview).not.toContain('<text');
    expect(drawingSvg({ ...data, elements: [{ ...element, strokeWidth: 4 }] }, [])).toContain(
      'stroke-width="1.8"',
    );
    expect(drawingDataSchema.parse(data).elements[0]).toEqual(element);
  });
  it('anchors selection outlines to rotated symbols in page coordinates, including after moving and resizing', () => {
    const symbol: DrawingElement = {
      id: 'valve',
      type: 'symbol',
      symbolCode: 'valve',
      x: 300,
      y: 250,
      rotation: 0,
      scale: 1,
    };
    for (const rotation of [0, 30, 90, 180, -90]) {
      for (const scale of [0.5, 1, 3]) {
        const element = transformDrawingElement({ ...symbol, rotation, scale }, 0, 140, 210);
        if (element.type !== 'symbol') throw new Error('Expected symbol');
        const svg = drawingSvg({ ...newDrawingData(), elements: [element] }, [], {
          selectedId: element.id,
          selectionFrame: true,
        });
        const outline = svg.match(/<path data-selection-frame="true"[^>]+\/>/)?.[0];
        expect(outline).toBeDefined();
        expect(outline).not.toContain('transform=');
        const coordinates = outline!
          .match(/ d="([^"]+)"/)![1]!
          .match(/-?\d+(?:\.\d+)?/g)!
          .map(Number);
        expect(coordinates).toHaveLength(8);
        expect(
          (coordinates[0]! + coordinates[2]! + coordinates[4]! + coordinates[6]!) / 4,
        ).toBeCloseTo(element.x, 2);
        expect(
          (coordinates[1]! + coordinates[3]! + coordinates[5]! + coordinates[7]!) / 4,
        ).toBeCloseTo(element.y, 2);
        const side = 70 * scale + 16;
        for (let i = 0; i < 8; i += 2) {
          const next = (i + 2) % 8;
          expect(
            Math.hypot(
              coordinates[i]! - coordinates[next]!,
              coordinates[i + 1]! - coordinates[next + 1]!,
            ),
          ).toBeCloseTo(side, 1);
        }
      }
    }
  });
  it('rotates text selection corners around the text anchor without a second SVG transform', () => {
    const element: DrawingElement = {
      id: 'label',
      type: 'text',
      text: 'AB',
      x: 300,
      y: 250,
      size: 20,
      rotation: 90,
    };
    const svg = drawingSvg({ ...newDrawingData(), elements: [element] }, [], {
      selectedId: element.id,
      selectionFrame: true,
    });
    expect(svg).toContain('data-selection-frame="true" d="M328 242 L328 284 L288 284 L288 242Z"');
  });
  it('resizes selections proportionally, enforces size limits and preserves inspection data', () => {
    const symbol: DrawingElement = {
      id: 'valve',
      type: 'symbol',
      x: 400,
      y: 300,
      symbolCode: 'valve',
      scale: 2,
      rotation: 30,
    };
    expect(transformDrawingElement(symbol, 60, 10, 20, 0.5)).toMatchObject({
      id: 'valve',
      x: 410,
      y: 320,
      rotation: 90,
      scale: 1,
    });
    expect(transformDrawingElement(symbol, 0, 0, 0, 0.01)).toMatchObject({ scale: 0.5 });
    expect(transformDrawingElement(symbol, 0, 0, 0, 100)).toMatchObject({ scale: 3 });
    const text: DrawingElement = {
      id: 'text',
      type: 'text',
      text: 'ÁGUA',
      x: 300,
      y: 300,
      size: 20,
    };
    expect(transformDrawingElement(text, 0, 0, 0, 0.5)).toMatchObject({ text: 'ÁGUA', size: 10 });
    expect(transformDrawingElement(text, 0, 0, 0, 10)).toMatchObject({ size: 40 });
    const dimension: DrawingElement = {
      id: 'dim',
      type: 'dimension',
      x1: 100,
      y1: 100,
      x2: 300,
      y2: 100,
      text: '200 mm',
      offset: 35,
      strokeWidth: 4,
    };
    expect(transformDrawingElement(dimension, 0, 0, 0, 0.5)).toEqual({
      ...dimension,
      x1: 150,
      x2: 250,
    });
    const point: DrawingElement = {
      id: 'point',
      type: 'point',
      x: 200,
      y: 300,
      reportPointId: 'weld-7',
    };
    expect(transformDrawingElement(point, 90, 0, 0, 0.1)).toEqual(point);
    for (const factor of [NaN, Infinity, 0, -1]) {
      expect(transformDrawingElement(symbol, 0, 0, 0, factor)).toBe(symbol);
    }
    expect(symbol.scale).toBe(2);
  });
  it('keeps resized closed shapes valid at page and minimum size limits', () => {
    const shape: DrawingElement = {
      id: 'shape',
      type: 'polyline',
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 100 },
        { x: 0, y: 0 },
      ],
      hatch: { spacing: 12, angle: 0 },
    };
    for (const factor of [0.001, 0.5, 2, 100]) {
      const result = transformDrawingElement(shape, 30, -100, -100, factor);
      expect(result.type).toBe('polyline');
      if (result.type !== 'polyline') continue;
      expect(result.points[0]).toEqual(result.points.at(-1));
      expect(drawingDataSchema.safeParse({ ...newDrawingData(), elements: [result] }).success).toBe(
        true,
      );
    }
  });
  it('rotates and moves selected elements without changing their identity or size', () => {
    const line: DrawingElement = {
      id: 'line',
      type: 'line',
      x1: 100,
      y1: 100,
      x2: 300,
      y2: 100,
      strokeWidth: 4,
    };
    expect(transformDrawingElement(line, 90, 20, 50)).toMatchObject({
      id: 'line',
      x1: 220,
      y1: 50,
      x2: 220,
      y2: 250,
      strokeWidth: 4,
    });
    const text: DrawingElement = {
      id: 'text',
      type: 'text',
      text: 'TQ',
      x: 400,
      y: 300,
      rotation: 170,
      size: 24,
    };
    expect(transformDrawingElement(text, 40, 15, -20)).toMatchObject({
      x: 415,
      y: 280,
      rotation: -150,
      text: 'TQ',
      size: 24,
    });
    const point: DrawingElement = {
      id: 'point',
      type: 'point',
      reportPointId: 'weld-7',
      x: 990,
      y: 790,
    };
    expect(transformDrawingElement(point, 90, 500, 500)).toMatchObject({
      reportPointId: 'weld-7',
      x: 1000,
      y: 800,
    });
    expect(line.x1).toBe(100);
  });
  it('keeps rotated hatches closed and in bounds, and rejects rotations too large for the page', () => {
    const hatch: DrawingElement = {
      id: 'triangle',
      type: 'polyline',
      points: [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 0, y: 100 },
        { x: 0, y: 0 },
      ],
      hatch: { spacing: 12, angle: 170 },
    };
    const rotated = transformDrawingElement(hatch, 45, -100, -100);
    expect(rotated.type).toBe('polyline');
    if (rotated.type !== 'polyline') return;
    expect(rotated.points[0]).toEqual(rotated.points.at(-1));
    expect(rotated.hatch).toEqual({ spacing: 12, angle: -145 });
    expect(drawingDataSchema.safeParse({ ...newDrawingData(), elements: [rotated] }).success).toBe(
      true,
    );
    const wide: DrawingElement = { id: 'wide', type: 'line', x1: 0, y1: 400, x2: 1000, y2: 400 };
    expect(transformDrawingElement(wide, 90)).toEqual(wide);
  });
  it('keeps selection transparency and moving outlines out of saved drawings and PDFs', () => {
    const elements: DrawingElement[] = [
      { id: 'line', type: 'line', x1: 100, y1: 100, x2: 250, y2: 150 },
      { id: 'text', type: 'text', x: 300, y: 200, text: 'TQ\nÁGUA', size: 24, rotation: 30 },
      { id: 'symbol', type: 'symbol', x: 400, y: 300, symbolCode: 'valve', scale: 2, rotation: 90 },
      { id: 'point', type: 'point', reportPointId: 'p1', x: 950, y: 400 },
      { id: 'marker', type: 'marker', number: '99', x: 300, y: 450 },
      {
        id: 'dim',
        type: 'dimension',
        x1: 200,
        y1: 500,
        x2: 400,
        y2: 500,
        text: '200 mm',
        offset: 35,
      },
      {
        id: 'shape',
        type: 'polyline',
        points: [
          { x: 500, y: 100 },
          { x: 650, y: 100 },
          { x: 600, y: 300 },
          { x: 500, y: 100 },
        ],
        hatch: { spacing: 18, angle: 90 },
      },
    ];
    for (const element of elements) {
      const data = { ...newDrawingData(), elements: [element] };
      const original = JSON.stringify(data);
      const points = [{ id: 'p1', number: '12345' }];
      const normal = drawingSvg(data, points);
      const selected = drawingSvg(data, points, {
        selectedId: element.id,
        selectionFrame: true,
        selectionOpacity: 0.25,
      });
      expect(selected).toContain('<g opacity="0.25">');
      expect(selected).toContain('data-selection-frame="true"');
      expect(selected).not.toContain('NaN');
      expect(selected).not.toContain('Infinity');
      const moved = drawingSvg({ ...data, elements: [moveElement(element, -20, 10)] }, points, {
        selectedId: element.id,
        selectionFrame: true,
      });
      expect(moved).not.toEqual(selected);
      expect(JSON.stringify(data)).toBe(original);
      expect(drawingSvg(data, points)).toBe(normal);
      expect(normal).not.toContain('data-selection-frame');
      expect(normal).not.toContain('<g opacity=');
    }
  });
  it('clips triangular hatching, resizes and rotates it while preserving closure and PDF data', () => {
    const triangle: DrawingElement = {
      id: 'h',
      type: 'polyline',
      points: [
        { x: 100, y: 100 },
        { x: 400, y: 100 },
        { x: 100, y: 400 },
        { x: 100, y: 100 },
      ],
      hatch: { spacing: 20, angle: 90 },
      strokeWidth: 4,
    };
    const segments = triangleHatchSegments(triangle.points, 20, 90);
    expect(segments.length).toBeGreaterThan(5);
    for (const { a, b } of segments)
      for (const p of [a, b]) {
        expect(p.x).toBeGreaterThanOrEqual(99.999);
        expect(p.y).toBeGreaterThanOrEqual(99.999);
        expect(p.x + p.y).toBeLessThanOrEqual(500.001);
      }
    const changed = moveHatchCorner(triangle, 0, -50, 20);
    expect(changed).toMatchObject({
      points: [
        { x: 50, y: 120 },
        { x: 400, y: 100 },
        { x: 100, y: 400 },
        { x: 50, y: 120 },
      ],
    });
    expect(moveHatchCorner(triangle, 0, 150, 150)).toEqual(triangle); // Collapsed triangle rejected.
    for (const e of [
      changed,
      transformHatch(triangle, 1.5, 0.7, 30),
      transformHatch(triangle, -1, 1),
    ]) {
      const data = drawingDataSchema.parse(
        JSON.parse(JSON.stringify({ ...newDrawingData(), grid: 'none', elements: [e] })),
      );
      const shape = data.elements[0];
      expect(shape?.type).toBe('polyline');
      if (shape?.type === 'polyline') expect(shape.points[0]).toEqual(shape.points[3]);
      const svg = drawingSvg(data, []);
      expect(svg).toContain('<polyline');
      expect(svg).toContain('<line');
      expect(svg).not.toContain('NaN');
      expect(svg).not.toContain('<pattern');
      expect(hitElement([triangle], { x: 160, y: 160 })?.id).toBe('h');
    }
    expect(
      drawingDataSchema.safeParse({
        ...newDrawingData(),
        elements: [{ ...triangle, points: triangle.points.slice(0, 3) }],
      }).success,
    ).toBe(false);
    expect(
      drawingDataSchema.safeParse({
        ...newDrawingData(),
        elements: [{ ...triangle, hatch: { spacing: 0, angle: 90 } }],
      }).success,
    ).toBe(false);
  });
  it('keeps typed and handwritten observations inside the app while printing each main drawing', () => {
    const report = {
      number: 'QA-01',
      reportDate: new Date('2026-10-18'),
      title: 'Inspection',
      specificData: {},
      company: { name: 'EMPRESA QA' },
      project: { name: 'Test' },
      reportType: { name: 'EVS' },
      points: [],
      signatures: [],
      media: [],
      drawings: [
        {
          data: {
            ...newDrawingData(),
            title: 'Drawing A',
            notes: 'NOTE_A <script> & test',
            notesDrawing: {
              elements: [
                {
                  id: 'hand',
                  type: 'polyline',
                  freehand: true,
                  points: [
                    { x: 100, y: 100 },
                    { x: 120, y: 115 },
                    { x: 150, y: 100 },
                  ],
                  strokeColor: '#DC2626',
                },
                {
                  id: 'caption',
                  type: 'text',
                  text: 'Nota <segura>',
                  x: 100,
                  y: 200,
                  color: '#16725B',
                },
              ],
            },
          },
        },
        { data: { ...newDrawingData(), title: 'Drawing B', notes: 'NOTE_B' } },
      ],
    } as unknown as PdfReport;
    for (const render of [renderEvs, renderReferenceDrawings]) {
      const html = render(report, new Map());
      const sheets = html.split('<article').filter((part) => part.includes('class="evs-drawing"'));
      expect(sheets).toHaveLength(2);
      expect(sheets[0]).toContain('Drawing A');
      expect(sheets[1]).toContain('Drawing B');
      expect(html).not.toContain('NOTE_A');
      expect(html).not.toContain('NOTE_B');
      expect(html).not.toContain('drawing-notes');
      expect(html).not.toContain('Nota &lt;segura&gt;');
      expect(html).not.toContain('#DC2626');
      expect(report.drawings[0]!.data.notes).toBe('NOTE_A <script> & test');
      expect(report.drawings[0]!.data.notesDrawing?.elements).toHaveLength(2);
    }
  });
  it('persists handwritten notes and text colors while rejecting unsafe or unsupported data', () => {
    const data = {
      ...newDrawingData(),
      notesDrawing: {
        elements: [
          { id: 'note', type: 'text' as const, text: 'NOTA', x: 100, y: 200, color: '#DC2626' },
        ],
      },
    };
    expect(drawingDataSchema.parse(JSON.parse(JSON.stringify(data))).notesDrawing).toEqual(
      data.notesDrawing,
    );
    expect(
      drawingDataSchema.safeParse({
        ...data,
        notesDrawing: {
          elements: [{ ...data.notesDrawing.elements[0], color: 'url(https://example.invalid)' }],
        },
      }).success,
    ).toBe(false);
    expect(
      drawingDataSchema.safeParse({
        ...data,
        notesDrawing: {
          elements: [
            {
              id: 'photo',
              type: 'image',
              mediaKey: 'x',
              x: 100,
              y: 100,
              width: 100,
              height: 100,
              rotation: 0,
            },
          ],
        },
      }).success,
    ).toBe(false);
    expect(
      drawingDataSchema.safeParse({
        ...data,
        notesDrawing: { elements: [...data.notesDrawing.elements, ...data.notesDrawing.elements] },
      }).success,
    ).toBe(false);
  });
  it('keeps an independent numbered marker when removing a point and preserves its geometry in PDF', () => {
    const point = { id: 'point-01', number: '01', data: { acceptable: true } };
    const drawings = [
      {
        data: {
          ...newDrawingData(),
          elements: [
            { id: 'line', type: 'line' as const, x1: 10, y1: 20, x2: 400, y2: 300 },
            {
              id: 'mark',
              type: 'point' as const,
              reportPointId: point.id,
              x: 200,
              y: 250,
              labelX: 240,
              labelY: 210,
            },
          ],
        },
      },
    ];
    const kept = removePointFromDrawings(drawings, point, true);
    const data = drawingDataSchema.parse(kept[0]!.data);
    expect(data.elements[1]).toMatchObject({
      type: 'marker',
      number: '01',
      x: 200,
      y: 250,
      labelX: 240,
      labelY: 210,
    });
    expect(data.elements[1]).not.toHaveProperty('reportPointId');
    const svg = drawingSvg(data, []);
    expect(svg).toContain('>01</text>');
    expect(svg).toContain('#16725B');
    expect(hitElement(data.elements, { x: 220, y: 250 })?.id).toBe('mark');
    expect(moveElement(data.elements[1]!, 10, 20)).toMatchObject({
      x: 210,
      y: 270,
      labelX: 250,
      labelY: 230,
    });
    expect(removePointFromDrawings(drawings, point, false)[0]!.data.elements).toHaveLength(1);
    expect(drawings[0]!.data.elements[1]!.type).toBe('point');
  });
  it('aligns the isometric lattice and constrains segments to the three axes', () => {
    const a = snapPosition({ x: 213, y: 311 }, 'isometric');
    expect(a.x / (20 * Math.sqrt(3))).toBeCloseTo(Math.round(a.x / (20 * Math.sqrt(3))));
    const end = constrainPosition({ x: 500, y: 470 }, a, 'isometric');
    const angle = Math.abs((Math.atan2(end.y - a.y, end.x - a.x) * 180) / Math.PI);
    expect([30, 90, 150].some((n) => Math.abs(angle - n) < 0.001)).toBe(true);
    expect(snapPosition({ x: 103, y: 196 }, 'orthogonal')).toEqual({ x: 100, y: 200 });
  });
  it('renders both linked and independent points as only a dot and adjacent number, including legacy labels', () => {
    const data = drawingDataSchema.parse({
      ...newDrawingData(),
      grid: 'none',
      elements: [
        { id: 'p', type: 'point', reportPointId: 'key', x: 100, y: 200, labelX: 800, labelY: 600 },
        { id: 'm', type: 'marker', number: '42', x: 995, y: 795 },
      ],
    });
    const svg = drawingSvg(data, [{ id: 'key', number: '01' }]);
    expect(svg).not.toContain('<path');
    expect(svg.match(/<rect/g)).toHaveLength(1); // Only the white sheet, no label boxes.
    expect(svg).toContain('<text x="112" y="206" text-anchor="start"');
    expect(svg).toContain('<text x="983" y="796" text-anchor="end"');
    expect(svg).toContain('>01</text>');
    expect(svg).toContain('>42</text>');
    expect(drawingPointLabel({ x: 5, y: 0 }, '01').y).toBe(18);
    expect(hitElement(data.elements, { x: 800, y: 600 })).toBeUndefined();
    expect(hitElement(data.elements, { x: 970, y: 790 })?.id).toBe('m');
  });
  it('persists stroke widths through parsing and moving, without changing the preview thickness on selection', () => {
    const data = drawingDataSchema.parse({
      ...newDrawingData(),
      grid: 'none',
      elements: [
        { id: 'l', type: 'line', x1: 50, y1: 50, x2: 200, y2: 200, strokeWidth: 8 },
        {
          id: 'p',
          type: 'polyline',
          points: [
            { x: 20, y: 40 },
            { x: 80, y: 90 },
          ],
          strokeWidth: 0.5,
        },
        {
          id: 's',
          type: 'symbol',
          symbolCode: 'valve',
          x: 400,
          y: 400,
          rotation: 0,
          strokeWidth: 6,
        },
        {
          id: 'd',
          type: 'dimension',
          x1: 50,
          y1: 500,
          x2: 200,
          y2: 500,
          text: '100 mm',
          strokeWidth: 3,
        },
        { id: 'old', type: 'line', x1: 50, y1: 600, x2: 200, y2: 600 },
      ],
    });
    const restored = drawingDataSchema.parse(JSON.parse(JSON.stringify(data)));
    expect(moveElement(restored.elements[0]!, 10, 20)).toMatchObject({ strokeWidth: 8 });
    for (const selectedId of [undefined, 'l']) {
      const svg = drawingSvg(restored, [], { selectedId });
      for (const width of [8, 0.5, 6, 3, 2.6]) expect(svg).toContain(`stroke-width="${width}"`);
    }
    for (const width of [0, -1, 61, Infinity]) {
      expect(
        drawingDataSchema.safeParse({
          ...data,
          elements: [{ ...data.elements[0], strokeWidth: width }],
        }).success,
      ).toBe(false);
    }
  });
  it('moves geometry without distorting it at the sheet boundary and selects by distance', () => {
    const line: DrawingElement = { id: 'l', type: 'line', x1: 100, y1: 100, x2: 300, y2: 200 };
    expect(moveElement(line, -500, -500)).toMatchObject({ x1: 0, y1: 0, x2: 200, y2: 100 });
    expect(hitElement([line], { x: 200, y: 155 })?.id).toBe('l');
    expect(hitElement([line], { x: 500, y: 500 })).toBeUndefined();
    const dimension: DrawingElement = {
      id: 'd',
      type: 'dimension',
      x1: 100,
      y1: 100,
      x2: 300,
      y2: 100,
      offset: 50,
      text: '200 mm',
    };
    expect(hitElement([dimension], { x: 200, y: 150 })?.id).toBe('d');
    expect(hitElement([dimension], { x: 200, y: 100 })).toBeUndefined();
    const point: DrawingElement = {
      id: 'p',
      type: 'point',
      reportPointId: 'point',
      x: 200,
      y: 200,
      labelX: 230,
      labelY: 170,
    };
    expect(moveElement(point, 10, 20)).toMatchObject({ x: 210, y: 220, labelX: 240, labelY: 190 });
  });
  it('continues from the last manual identifier and skips numbers already used', () => {
    expect(
      nextPointNumber([{ number: '01' }, { number: '2' }, { number: 'S-03' }, { number: '04' }]),
    ).toBe('05');
    expect(nextPointNumber([])).toBe('1');
    expect(nextPointNumber([{ number: '10' }])).toBe('11');
    expect(nextPointNumber([{ number: 'S-09' }])).toBe('S-10');
    expect(nextPointNumber([{ number: '03' }, { number: '1' }, { number: '02' }])).toBe('04');
    expect(nextPointNumber([{ number: 's-02' }, { number: 'S-01' }])).toBe('S-03');
  });
  it('renders and selects multiline rotated text and the isometric components', () => {
    const text: DrawingElement = {
      id: 'caption',
      type: 'text',
      text: 'TQ\nÁGUA & <IONIZADA>',
      x: 300,
      y: 300,
      rotation: 90,
      size: 20,
    };
    const symbol: DrawingElement = {
      id: 'v',
      type: 'symbol',
      symbolCode: 'ball-valve',
      x: 500,
      y: 400,
      rotation: 30,
      scale: 2,
    };
    const data = drawingDataSchema.parse({ ...newDrawingData(), elements: [text, symbol] });
    const svg = drawingSvg(data, []);
    expect(svg).toContain('rotate(90 300 300)');
    expect(svg).toContain('dy="25"');
    expect(svg).toContain('ÁGUA &amp; &lt;IONIZADA&gt;');
    expect(svg).toContain('rotate(30) scale(2)');
    expect(hitElement([text], { x: 280, y: 400 })?.id).toBe('caption');
    expect(hitElement([symbol], { x: 550, y: 400 })?.id).toBe('v');
  });
  it('rejects unsupported shapes, invalid coordinates, repeated ids and repeated markers', () => {
    const d = newDrawingData();
    expect(
      drawingDataSchema.safeParse({
        ...d,
        elements: [{ id: 'x', type: 'html', html: '<script/>' }],
      }).success,
    ).toBe(false);
    const e = { id: 'p', type: 'point', reportPointId: 'p1', x: 200, y: 200 };
    expect(drawingDataSchema.safeParse({ ...d, elements: [{ ...e, y: 900 }] }).success).toBe(false);
    expect(drawingDataSchema.safeParse({ ...d, elements: [e, e] }).success).toBe(false);
    expect(drawingDataSchema.safeParse({ ...d, elements: [e, { ...e, id: 'q' }] }).success).toBe(
      false,
    );
  });
  it('escapes labels and resolves the current point number in the same SVG used for PDF', () => {
    const data = drawingDataSchema.parse({
      ...newDrawingData(),
      elements: [
        { id: 't', type: 'text', text: '<script> & "caption"', x: 10, y: 20 },
        { id: 'p', type: 'point', reportPointId: 'key', x: 100, y: 100 },
      ],
    });
    const svg = drawingSvg(data, [{ id: 'key', number: 'S-42', data: { acceptable: false } }]);
    expect(svg).toContain('S-42');
    expect(svg).toContain('#AF302B');
    expect(svg).toContain('&lt;script&gt;');
    expect(svg).not.toContain('<script>');
    expect(drawingSvg(data, [{ id: 'key', number: 'S-43' }])).toContain('S-43');
  });
});
