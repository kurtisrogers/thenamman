/**
 * Tiny linear least-squares solver via ridge-regularised normal equations.
 * Sizes here are small (a few dozen basis functions), so an O(n^3) Gaussian
 * elimination is more than fast enough and keeps the bundle dependency-free.
 */

/**
 * Solve `min_h || design * h - target ||^2 + ridge * ||h||^2`.
 *
 * @param design rows = samples, cols = basis functions
 * @param target one value per sample
 * @param ridge small non-negative regularisation term
 * @returns coefficient per basis function
 */
export function solveLeastSquares(
  design: number[][],
  target: number[],
  ridge = 1e-6,
): number[] {
  const rows = design.length;
  const cols = design[0].length;

  // Normal equations: (Xᵀ X + ridge·I) h = Xᵀ y
  const ata: number[][] = Array.from({ length: cols }, () =>
    new Array(cols).fill(0),
  );
  const atb: number[] = new Array(cols).fill(0);

  for (let r = 0; r < rows; r++) {
    const row = design[r];
    const y = target[r];
    for (let i = 0; i < cols; i++) {
      const xi = row[i];
      atb[i] += xi * y;
      const ataI = ata[i];
      for (let j = i; j < cols; j++) {
        ataI[j] += xi * row[j];
      }
    }
  }
  // Mirror the symmetric matrix and add ridge on the diagonal.
  for (let i = 0; i < cols; i++) {
    ata[i][i] += ridge;
    for (let j = 0; j < i; j++) ata[i][j] = ata[j][i];
  }

  return solveLinearSystem(ata, atb);
}

/** Solve `A x = b` for a square matrix via Gaussian elimination w/ partial pivoting. */
export function solveLinearSystem(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (pivot !== col) {
      const tmp = m[pivot];
      m[pivot] = m[col];
      m[col] = tmp;
    }
    const pivotVal = m[col][col];
    if (Math.abs(pivotVal) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col] / pivotVal;
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }

  const x = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const pivotVal = m[i][i];
    x[i] = Math.abs(pivotVal) < 1e-12 ? 0 : m[i][n] / pivotVal;
  }
  return x;
}
