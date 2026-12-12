<?php

declare(strict_types=1);

use MocnyDrop\Json;
use MocnyDrop\Reel;
use MocnyDrop\Rzadkosc;
use MocnyDrop\Wedka;

require_once __DIR__ . '/_bootstrap.php';

Json::requireMethod('GET');

$wedki = Wedka::aktywne();

Json::success([
    'wedki' => array_map(static fn (Wedka $wedka): array => $wedka->doApi(), $wedki),
    'rzadkosci' => array_map(
        static fn (Rzadkosc $rzadkosc): array => $rzadkosc->doApi(),
        array_values(Rzadkosc::wszystkie())
    ),
    'reel' => Reel::settings(),
]);
