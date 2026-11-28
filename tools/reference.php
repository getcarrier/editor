<?php

/*
 * Dumps Carrier's own rendering of every fixture as JSON, so the TypeScript port can be
 * compared cell by cell.
 *
 *   php tools/reference.php [/path/to/carrier]
 *
 * Reads the Carrier checkout (default ../carrier) through its autoloader; writes nothing there.
 * Inputs: the stock art of the default and amber themes, and tests/fixtures/synthetic/*.
 * Output: tests/fixtures/reference/<name>.json, and <name>.html from `php carrier art:show --html`.
 */

declare(strict_types=1);

use Carrier\Art\ArtRepository;
use Carrier\Art\Canvas;
use Carrier\Art\CanvasRenderer;
use Carrier\Art\Mci;
use Carrier\Art\ViewExtractor;
use Carrier\Session\Session;
use Carrier\Terminal\ColorMode;

$carrier = realpath($argv[1] ?? __DIR__ . '/../../carrier') ?: exit("Carrier checkout not found\n");
require $carrier . '/vendor/autoload.php';

$root = dirname(__DIR__);
$out = "{$root}/tests/fixtures/reference";
@mkdir($out, 0o775, true);

/** Values used for display codes in the reference fills; the tests use the same table. */
$samples = json_decode((string) file_get_contents("{$root}/tests/fixtures/samples.json"), true);
$mci = (new ReflectionClass(Mci::class))->newInstanceWithoutConstructor();
(new ReflectionProperty(Mci::class, 'codes'))->setValue($mci, array_map(static fn ($v) => static fn () => $v, $samples));
$session = (new ReflectionClass(Session::class))->newInstanceWithoutConstructor();

$inputs = [];
foreach (['default' => 'kits/board/resources/themes/default/art', 'amber' => 'kits/amber/resources/themes/amber/art'] as $theme => $dir) {
    foreach (glob("{$carrier}/packages/framework/{$dir}/*.ans") as $path) {
        $inputs["{$theme}-" . basename($path, '.ans')] = $path;
    }
}
foreach (glob("{$root}/tests/fixtures/synthetic/*") as $path) {
    $inputs['synthetic-' . basename($path)] = $path;
}

$dump = static function (Canvas $canvas): array {
    $rows = [];
    for ($y = 0; $y < $canvas->height(); $y++) {
        $chars = [];
        $attrs = [];
        for ($x = 0; $x < $canvas->width; $x++) {
            $chars[] = $canvas->char($x, $y);
            $attrs[] = $canvas->attr($x, $y);
        }
        $runs = [];
        foreach ($attrs as $attr) {
            if ($runs !== [] && $runs[count($runs) - 1][0] === $attr) {
                $runs[count($runs) - 1][1]++;
            } else {
                $runs[] = [$attr, 1];
            }
        }
        $rows[] = ['text' => implode('', $chars), 'attrs' => $runs, 'length' => $canvas->rowLength($y), 'set' => isset($canvas->chars[$y])];
    }

    return ['width' => $canvas->width, 'height' => $canvas->height(), 'rows' => $rows];
};

$views = static fn (array $views): array => array_values(array_map(static fn ($v) => [
    'id' => $v->id, 'type' => $v->type, 'number' => $v->number, 'col' => $v->col, 'row' => $v->row,
    'width' => $v->width, 'attr' => $v->attr->pack(), 'focus' => $v->focusAttr?->pack(), 'fill' => $v->fill,
    'color' => $v->color(), 'focusColor' => $v->color(true),
], $views));

foreach ($inputs as $name => $path) {
    $file = ArtRepository::load($path);
    $sauce = $file->sauce;

    // art:info path: render, extract views without filling.
    $raw = $file->canvas();
    $info = clone $raw;
    $infoViews = ViewExtractor::extract($info);

    // ArtPresenter path, through Carrier's own Mci with the sample table as its registered codes.
    if ($file->isCp437()) {
        $shown = $file->canvas();
        $mci->fill($shown, $session);
    } else {
        $shown = $file->canvas($mci->substitute($file->text, $session));
    }
    $shown->trim();
    $filled = clone $shown;
    $shownViews = ViewExtractor::extract($shown);

    file_put_contents("{$out}/{$name}.json", json_encode([
        'file' => basename($path),
        'bytes' => base64_encode((string) file_get_contents($path)),
        'text' => $file->text,
        'sauce' => $sauce === null ? null : [
            'title' => $sauce->title, 'author' => $sauce->author, 'group' => $sauce->group, 'date' => $sauce->date,
            'fileSize' => $sauce->fileSize, 'dataType' => $sauce->dataType, 'fileType' => $sauce->fileType,
            'tinfo1' => $sauce->tinfo1, 'tinfo2' => $sauce->tinfo2, 'tinfo3' => $sauce->tinfo3, 'tinfo4' => $sauce->tinfo4,
            'flags' => $sauce->flags, 'font' => $sauce->font, 'comments' => $sauce->comments,
            'toBytes' => base64_encode($sauce->toBytes()),
        ],
        'raw' => $dump($raw),
        'info' => ['canvas' => $dump($info), 'views' => $views($infoViews)],
        'filled' => $dump($filled),
        'shown' => ['canvas' => $dump($shown), 'views' => $views($shownViews)],
        'lines' => [
            'bold' => CanvasRenderer::lines($raw, 400, ColorMode::Bold),
            'cterm' => CanvasRenderer::lines($raw, 400, ColorMode::CTerm),
            'aixterm' => CanvasRenderer::lines($raw, 400, ColorMode::Aixterm),
            '256' => CanvasRenderer::lines($raw, 400, ColorMode::Xterm256),
            'rgb' => CanvasRenderer::lines($raw, 80, ColorMode::TrueColor),
        ],
        'html' => CanvasRenderer::html($raw),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR));

    // The command a sysop runs, for the stock art: php carrier art:show <file> --html=<out>.
    if (! str_starts_with($name, 'synthetic-')) {
        $html = "{$out}/{$name}.html";
        passthru('cd ' . escapeshellarg($carrier) . ' && php carrier art:show ' . escapeshellarg($path) . ' --html=' . escapeshellarg($html) . ' > /dev/null');
    }

    echo "  {$name}\n";
}

// The board settings art:show fills BN, SN, BT and BL from.
$env = [];
foreach (file("{$carrier}/.env", FILE_IGNORE_NEW_LINES) ?: [] as $line) {
    if (preg_match('/^(BBS_\w+)=("?)(.*)\2$/', $line, $m)) {
        $env[$m[1]] = $m[3];
    }
}
file_put_contents("{$out}/board.json", json_encode([
    'BN' => $env['BBS_NAME'] ?? 'Carrier BBS', 'SN' => $env['BBS_SYSOP'] ?? 'Sysop',
    'BT' => $env['BBS_TAGLINE'] ?? '', 'BL' => $env['BBS_LOCATION'] ?? '',
], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
