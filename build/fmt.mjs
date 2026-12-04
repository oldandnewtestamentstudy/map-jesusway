// Компактная запись JSON: короткие объекты и массивы — в одну строку,
// длинные раскрываются по строкам. Так файлы данных удобно читать и править.
const LIMIT = 120;

export function fmt(value) {
  return write(value, '') + '\n';
}

function write(v, ind) {
  const flat = spaced(v);
  if (v === null || typeof v !== 'object' || flat.length + ind.length <= LIMIT) return flat;
  const next = ind + '  ';
  if (Array.isArray(v)) {
    // массив чисел, строк или пар координат — по нескольку в строку
    if (v.every(x => typeof x === 'number' || typeof x === 'string' || (Array.isArray(x) && x.every(y => typeof y === 'number')))) {
      const lines = [];
      let line = '';
      for (const x of v) {
        const t = spaced(x);
        if (line && (next + line + ', ' + t).length > LIMIT) { lines.push(line + ','); line = t; }
        else line = line ? line + ', ' + t : t;
      }
      lines.push(line);
      return '[\n' + lines.map(l => next + l).join('\n') + '\n' + ind + ']';
    }
    return '[\n' + v.map(x => next + write(x, next)).join(',\n') + '\n' + ind + ']';
  }
  const keys = Object.keys(v);
  return '{\n' + keys.map(k => next + JSON.stringify(k) + ': ' + write(v[k], next)).join(',\n') + '\n' + ind + '}';
}

// однострочная запись с пробелами после «:» и «,»
function spaced(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(spaced).join(', ') + ']';
  return '{' + Object.keys(v).map(k => JSON.stringify(k) + ': ' + spaced(v[k])).join(', ') + '}';
}
