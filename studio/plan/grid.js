export function physicalGrid(items) {
  const height = Math.max(...items.map(item => item.row));
  const width = Math.max(...items.map(item => item.col));
  const byPosition = new Map(items.map(item => [position(item.row, item.col), item]));
  return Array.from({length: height}, (_, y) =>
    Array.from({length: width}, (_, x) => byPosition.get(position(y + 1, x + 1)) ?? null));
}

function position(y, x) {
  return y + ":" + x;
}

export function checkGrid(profile) {
  const grid = physicalGrid(profile.items);
  const width = grid[0].length;
  const rowGaps = grid.flatMap((row, i) => row.every(item => !item) ? [i + 1] : []);
  const columnGaps = [];
  for (let column = 0; column < width; column++) {
    if (grid.every(row => row[column] === null)) {
      columnGaps.push(column + 1);
    }
  }
  const byLabel = new Map();
  for (const item of profile.items) {
    const key = item.label.normalize("NFKC").toLocaleLowerCase();
    if (!byLabel.has(key)) {
      byLabel.set(key, []);
    }
    byLabel.get(key).push(item);
  }
  return {
    grid,
    rows: grid.length,
    columns: width,
    empty: grid.length * width - profile.items.length,
    rowGaps,
    columnGaps,
    duplicateLabels: [...byLabel.values()].filter(items => items.length > 1),
  };
}

export function orientedNeighbors(grid, row, col) {
  const results = [];
  for (const [dy, dx, label] of [[-1, 0, "上"], [1, 0, "下"], [0, -1, "左"], [0, 1, "右"]]) {
    let y = row - 1 + dy;
    let x = col - 1 + dx;
    let distance = 1;
    while (y >= 0 && x >= 0 && y < grid.length && x < grid[0].length) {
      const found = grid[y][x];
      if (found) {
        results.push({direction: label, distance, item: found});
        break;
      }
      y += dy;
      x += dx;
      distance++;
    }
  }
  return results;
}

export function physicalCaption(item) {
  return "第 " + item.row + " 行，第 " + item.col + " 列";
}

