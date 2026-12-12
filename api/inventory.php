<?php

declare(strict_types=1);

use MocnyDrop\ApiException;
use MocnyDrop\Ekwipunek;
use MocnyDrop\Json;
use MocnyDrop\Token;

require_once __DIR__ . '/_bootstrap.php';

Json::requireMethod('GET', 'POST');

$uzytkownik = Token::wymagajZalogowania();
$ekwipunek = new Ekwipunek($uzytkownik->id);

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    $body = Json::readBody();
    $akcja = Json::stringField($body, 'akcja', 'sprzedaj');

    if ($akcja !== 'sprzedaj') {
        throw ApiException::badRequest('Nieznana akcja ekwipunku.', 'invalid_action');
    }

    $ids = $body['ekwipunek_ids'] ?? null;

    if (!is_array($ids)) {
        throw ApiException::badRequest('Pole ekwipunek_ids musi być tablicą.', 'invalid_ids');
    }

    Json::success($ekwipunek->sprzedajWpisy($ids));
}

$includeSold = filter_var($_GET['z_sprzedanymi'] ?? '0', FILTER_VALIDATE_BOOL);

Json::success([
    'ekwipunek' => $ekwipunek->lista($includeSold),
    'podsumowanie' => $ekwipunek->podsumowanie(),
]);
