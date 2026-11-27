<?php
declare(strict_types=1);

/**
 * Pure-PHP ISO/IEC 18004 QR Code Matrix Encoder (Byte Mode, Error Correction Level M, Versions 1-10).
 * Zero external GD/Imagick/Composer dependencies.
 */
class AnimedQr
{
    private const SPECS = [
        1  => [26,  10, 1, [],              0],
        2  => [44,  16, 1, [6, 18],         0],
        3  => [70,  26, 1, [6, 22],         0],
        4  => [100, 36, 2, [6, 26],         0],
        5  => [134, 48, 2, [6, 30],         0],
        6  => [172, 64, 4, [6, 34],         0],
        7  => [196, 72, 4, [6, 22, 38],     31892],
        8  => [242, 88, 4, [6, 24, 42],     34236],
        9  => [292, 110, 5, [6, 26, 46],    39577],
        10 => [346, 130, 5, [6, 28, 50],    42195],
    ];

    private const FORMAT_BITS_M = [
        21522, 20773, 24188, 23371, 17913, 16590, 20375, 19104,
    ];

    /**
     * Encodes UTF-8/ASCII text into a 2D square matrix of ints (1 = dark module, 0 = light module).
     * @return array<int, array<int, int>>
     */
    public static function encode(string $text): array
    {
        $bytes = array_values(unpack('C*', $text) ?: []);
        $byteLen = count($bytes);

        $chosenVersion = 10;
        foreach (self::SPECS as $ver => [$totalCw, $ecCw]) {
            $dataCw = $totalCw - $ecCw;
            $ccBits = $ver >= 10 ? 16 : 8;
            $neededBits = 4 + $ccBits + ($byteLen * 8);
            if ($neededBits <= $dataCw * 8) {
                $chosenVersion = $ver;
                break;
            }
        }

        [$totalCw, $ecCw, $blocks, $alignCenters, $versionBits] = self::SPECS[$chosenVersion];
        $dataCw = $totalCw - $ecCw;
        $ccBits = $chosenVersion >= 10 ? 16 : 8;

        // Build bitstream: mode (0100), char count, raw bytes, terminator, padding
        $bits = [];
        $maxBytes = intdiv(($dataCw * 8) - 4 - $ccBits, 8);
        $encodeCount = min($byteLen, $maxBytes);
        self::pushBits($bits, 0b0100, 4);
        self::pushBits($bits, $encodeCount, $ccBits);
        for ($i = 0; $i < $encodeCount; $i++) {
            self::pushBits($bits, $bytes[$i], 8);
        }
        $maxBits = $dataCw * 8;
        $termLen = min(4, $maxBits - count($bits));
        for ($i = 0; $i < $termLen; $i++) {
            $bits[] = 0;
        }
        while (count($bits) % 8 !== 0) {
            $bits[] = 0;
        }

        $dataCodewords = [];
        for ($i = 0; $i < count($bits); $i += 8) {
            $val = 0;
            for ($b = 0; $b < 8; $b++) {
                $val = ($val << 1) | $bits[$i + $b];
            }
            $dataCodewords[] = $val;
        }
        $padBytes = [0xEC, 0x11];
        $padIdx = 0;
        while (count($dataCodewords) < $dataCw) {
            $dataCodewords[] = $padBytes[$padIdx % 2];
            $padIdx++;
        }

        // Split into RS blocks & interleave
        $ecPerBlock = intdiv($ecCw, $blocks);
        $longBlocks = $totalCw % $blocks;
        $shortBlocks = $blocks - $longBlocks;
        $shortDataCw = intdiv($totalCw, $blocks) - $ecPerBlock;

        $blockData = [];
        $blockEc = [];
        $offset = 0;
        $rsPoly = self::rsGeneratorPoly($ecPerBlock);

        for ($b = 0; $b < $blocks; $b++) {
            $len = $b < $shortBlocks ? $shortDataCw : $shortDataCw + 1;
            $slice = array_slice($dataCodewords, $offset, $len);
            $offset += $len;
            $blockData[] = $slice;
            $blockEc[] = self::rsComputeRemainder($slice, $rsPoly);
        }

        $allCodewords = [];
        $maxDataLen = $shortDataCw + ($longBlocks > 0 ? 1 : 0);
        for ($i = 0; $i < $maxDataLen; $i++) {
            for ($b = 0; $b < $blocks; $b++) {
                if ($i < count($blockData[$b])) {
                    $allCodewords[] = $blockData[$b][$i];
                }
            }
        }
        for ($i = 0; $i < $ecPerBlock; $i++) {
            for ($b = 0; $b < $blocks; $b++) {
                $allCodewords[] = $blockEc[$b][$i];
            }
        }

        $size = 17 + (4 * $chosenVersion);
        $modules = array_fill(0, $size, array_fill(0, $size, 0));
        $isFunc = array_fill(0, $size, array_fill(0, $size, false));

        // 1. Function patterns
        self::drawFinder($modules, $isFunc, 0, 0, $size);
        self::drawFinder($modules, $isFunc, $size - 7, 0, $size);
        self::drawFinder($modules, $isFunc, 0, $size - 7, $size);

        // Timing patterns
        for ($i = 8; $i < $size - 8; $i++) {
            $bit = ($i % 2 === 0) ? 1 : 0;
            $modules[6][$i] = $bit;
            $isFunc[6][$i] = true;
            $modules[$i][6] = $bit;
            $isFunc[$i][6] = true;
        }

        // Alignment patterns
        if (count($alignCenters) >= 2) {
            foreach ($alignCenters as $r) {
                foreach ($alignCenters as $c) {
                    $inTopLeft = ($r === 6 && $c === 6);
                    $inTopRight = ($r === 6 && $c === $size - 7);
                    $inBottomLeft = ($r === $size - 7 && $c === 6);
                    if ($inTopLeft || $inTopRight || $inBottomLeft) {
                        continue;
                    }
                    self::drawAlignment($modules, $isFunc, $r, $c);
                }
            }
        }

        // Dark module & format reserve
        $modules[$size - 8][8] = 1;
        $isFunc[$size - 8][8] = true;
        for ($i = 0; $i <= 8; $i++) {
            if (!$isFunc[8][$i]) $isFunc[8][$i] = true;
            if (!$isFunc[$i][8]) $isFunc[$i][8] = true;
        }
        for ($i = $size - 8; $i < $size; $i++) {
            $isFunc[8][$i] = true;
            if ($i !== $size - 8) $isFunc[$i][8] = true;
        }

        // Version info (V7+)
        if ($chosenVersion >= 7 && $versionBits > 0) {
            for ($i = 0; $i < 18; $i++) {
                $bit = ($versionBits >> $i) & 1;
                $a = intdiv($i, 3);
                $b = $i % 3 + $size - 11;
                $modules[$a][$b] = $bit;
                $isFunc[$a][$b] = true;
                $modules[$b][$a] = $bit;
                $isFunc[$b][$a] = true;
            }
        }

        // 2. Place data + EC bits in zig-zag order
        $bitIdx = 0;
        $totalBits = count($allCodewords) * 8;
        for ($right = $size - 1; $right >= 1; $right -= 2) {
            if ($right === 6) $right = 5;
            for ($vert = 0; $vert < $size; $vert++) {
                for ($j = 0; $j < 2; $j++) {
                    $x = $right - $j;
                    $upward = ((($right + 1) & 2) === 0);
                    $y = $upward ? ($size - 1 - $vert) : $vert;
                    if (!$isFunc[$y][$x] && $bitIdx < $totalBits) {
                        $cw = $allCodewords[$bitIdx >> 3];
                        $modules[$y][$x] = ($cw >> (7 - ($bitIdx & 7))) & 1;
                        $bitIdx++;
                    }
                }
            }
        }

        // 3. Evaluate 8 masks and pick lowest penalty
        $bestPenalty = PHP_INT_MAX;
        $bestMatrix = $modules;
        for ($mask = 0; $mask < 8; $mask++) {
            $cand = $modules;
            self::applyMask($cand, $isFunc, $size, $mask);
            self::drawFormatBits($cand, $size, self::FORMAT_BITS_M[$mask]);
            $pen = self::penaltyScore($cand, $size);
            if ($pen < $bestPenalty) {
                $bestPenalty = $pen;
                $bestMatrix = $cand;
            }
        }

        return $bestMatrix;
    }

    private static function pushBits(array &$bits, int $val, int $len): void
    {
        for ($i = $len - 1; $i >= 0; $i--) {
            $bits[] = ($val >> $i) & 1;
        }
    }

    private static function drawFinder(array &$m, array &$f, int $row, int $col, int $size): void
    {
        for ($dy = -1; $dy <= 7; $dy++) {
            for ($dx = -1; $dx <= 7; $dx++) {
                $y = $row + $dy;
                $x = $col + $dx;
                if ($y < 0 || $y >= $size || $x < 0 || $x >= $size) continue;
                $dist = max(abs($dy - 3), abs($dx - 3));
                $m[$y][$x] = ($dist !== 2 && $dist !== 4) ? 1 : 0;
                $f[$y][$x] = true;
            }
        }
    }

    private static function drawAlignment(array &$m, array &$f, int $cy, int $cx): void
    {
        for ($dy = -2; $dy <= 2; $dy++) {
            for ($dx = -2; $dx <= 2; $dx++) {
                $dist = max(abs($dy), abs($dx));
                $m[$cy + $dy][$cx + $dx] = ($dist !== 1) ? 1 : 0;
                $f[$cy + $dy][$cx + $dx] = true;
            }
        }
    }

    private static function drawFormatBits(array &$m, int $size, int $fmt): void
    {
        for ($i = 0; $i <= 5; $i++) $m[8][$i] = ($fmt >> (14 - $i)) & 1;
        $m[8][7] = ($fmt >> 8) & 1;
        $m[8][8] = ($fmt >> 7) & 1;
        $m[7][8] = ($fmt >> 6) & 1;
        for ($i = 9; $i < 15; $i++) $m[14 - $i][8] = ($fmt >> (14 - $i)) & 1;

        for ($i = 0; $i < 7; $i++) $m[$size - 1 - $i][8] = ($fmt >> (14 - $i)) & 1;
        for ($i = 7; $i < 15; $i++) $m[8][$size - 15 + $i] = ($fmt >> (14 - $i)) & 1;
        $m[$size - 8][8] = 1;
    }

    private static function applyMask(array &$m, array $f, int $size, int $mask): void
    {
        for ($y = 0; $y < $size; $y++) {
            for ($x = 0; $x < $size; $x++) {
                if ($f[$y][$x]) continue;
                $inv = match ($mask) {
                    0 => (($y + $x) % 2) === 0,
                    1 => ($y % 2) === 0,
                    2 => ($x % 3) === 0,
                    3 => (($y + $x) % 3) === 0,
                    4 => ((intdiv($y, 2) + intdiv($x, 3)) % 2) === 0,
                    5 => (($y * $x) % 2 + ($y * $x) % 3) === 0,
                    6 => (((($y * $x) % 2) + (($y * $x) % 3)) % 2) === 0,
                    7 => (((($y + $x) % 2) + (($y * $x) % 3)) % 2) === 0,
                    default => false,
                };
                if ($inv) $m[$y][$x] ^= 1;
            }
        }
    }

    private static function penaltyScore(array $m, int $size): int
    {
        $penalty = 0;
        // Rule 1: Adjacent modules in row/column
        for ($y = 0; $y < $size; $y++) {
            $runColor = $m[$y][0];
            $runLen = 1;
            for ($x = 1; $x < $size; $x++) {
                if ($m[$y][$x] === $runColor) {
                    $runLen++;
                } else {
                    if ($runLen >= 5) $penalty += 3 + ($runLen - 5);
                    $runColor = $m[$y][$x];
                    $runLen = 1;
                }
            }
            if ($runLen >= 5) $penalty += 3 + ($runLen - 5);
        }
        for ($x = 0; $x < $size; $x++) {
            $runColor = $m[0][$x];
            $runLen = 1;
            for ($y = 1; $y < $size; $y++) {
                if ($m[$y][$x] === $runColor) {
                    $runLen++;
                } else {
                    if ($runLen >= 5) $penalty += 3 + ($runLen - 5);
                    $runColor = $m[$y][$x];
                    $runLen = 1;
                }
            }
            if ($runLen >= 5) $penalty += 3 + ($runLen - 5);
        }
        // Rule 2: 2x2 blocks
        for ($y = 0; $y < $size - 1; $y++) {
            for ($x = 0; $x < $size - 1; $x++) {
                $c = $m[$y][$x];
                if ($m[$y][$x + 1] === $c && $m[$y + 1][$x] === $c && $m[$y + 1][$x + 1] === $c) {
                    $penalty += 3;
                }
            }
        }
        // Rule 4: Dark module balance
        $dark = 0;
        for ($y = 0; $y < $size; $y++) {
            for ($x = 0; $x < $size; $x++) {
                if ($m[$y][$x] === 1) $dark++;
            }
        }
        $total = $size * $size;
        $k = intdiv(abs(($dark * 20) - ($total * 10)), $total);
        $penalty += $k * 10;
        return $penalty;
    }

    private static function gfMul(int $a, int $b): int
    {
        $res = 0;
        for ($i = 7; $i >= 0; $i--) {
            $res = ($res << 1) ^ (($res >> 7) * 0x11D);
            if (($b >> $i) & 1) {
                $res ^= $a;
            }
        }
        return $res & 0xFF;
    }

    /** @return array<int, int> */
    private static function rsGeneratorPoly(int $degree): array
    {
        $poly = array_fill(0, $degree, 0);
        $poly[$degree - 1] = 1;
        $root = 1;
        for ($i = 0; $i < $degree; $i++) {
            for ($j = 0; $j < $degree; $j++) {
                $poly[$j] = self::gfMul($poly[$j], $root);
                if ($j + 1 < $degree) {
                    $poly[$j] ^= $poly[$j + 1];
                }
            }
            $root = self::gfMul($root, 0x02);
        }
        return $poly;
    }

    /**
     * @param array<int, int> $data
     * @param array<int, int> $divisor
     * @return array<int, int>
     */
    private static function rsComputeRemainder(array $data, array $divisor): array
    {
        $deg = count($divisor);
        $rem = array_fill(0, $deg, 0);
        foreach ($data as $byte) {
            $factor = $byte ^ array_shift($rem);
            $rem[] = 0;
            for ($i = 0; $i < $deg; $i++) {
                $rem[$i] ^= self::gfMul($divisor[$i], $factor);
            }
        }
        return $rem;
    }
}
