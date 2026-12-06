import { LESSONS, TRACKS } from './lessons.js';
import { LABS, LAB_TRACKS } from './labs.js';
import { GLOSSARY } from './glossary.js';
const refs = [];
for (const l of LESSONS) for (const r of l.refs) refs.push({ lessonId: l.id, title: r.title, url: r.url });
// labs cite the references of their related lessons
for (const lab of LABS) for (const id of lab.lessons) { const l = LESSONS.find((x) => x.id === id); refs.push({ labId: lab.id, viaLesson: id, title: l.refs[0].title, url: l.refs[0].url }); }
const out = {
  generated: 'node frontend/js/edu/content/export-references.mjs > frontend/js/edu/content/references.json',
  lessons: LESSONS.map((l) => ({ id: l.id, track: l.track, title: l.title, quiz: l.quiz.length, frames: l.diagram ? l.diagram.frames.length : 0, table: !!(l.diagram && l.diagram.table), widgets: [l.widget, ...(l.widgets || [])].filter(Boolean), live: (l.live || []).map((x) => x.kind), labs: l.labs })),
  labs: LABS.map((l) => ({ id: l.id, title: l.title, track: l.track, steps: l.steps.length, lessons: l.lessons, objectives: l.objectives ? { ko: l.objectives.ko.length, en: l.objectives.en.length } : null, path: l.path ? l.path.nodes : null, challenge: !!l.challenge })),
  tracks: { lessons: TRACKS.map((t) => t.id), labs: LAB_TRACKS.map((t) => t.id) },
  glossary: GLOSSARY.length,
  references: refs,
};
// sanity
const ids = new Set(LESSONS.map((l) => l.id));
for (const l of LESSONS) { for (const t of l.terms) if (!GLOSSARY.find((g) => g.id === t)) console.error('missing term', t); for (const x of l.labs) if (!LABS.find((y) => y.id === x)) console.error('missing lab', x); }
for (const g of GLOSSARY) if (!ids.has(g.lesson)) console.error('glossary lesson missing', g.id);
for (const lab of LABS) for (const x of lab.lessons) if (!ids.has(x)) console.error('lab lesson missing', x);
console.log(JSON.stringify(out, null, 1));
