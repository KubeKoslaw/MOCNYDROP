<?php

declare(strict_types=1);

namespace MocnyDrop\Tests;

use PHPUnit\Framework\TestCase as PhpUnitTestCase;

final class JsonTest extends PhpUnitTestCase
{
    private const MAX_BODY_BYTES = 64 * 1024;

    public function testPoprawnyJsonJestOdczytywany(): void
    {
        $body = '{"nazwa":"Mocny Drop","liczba":2}';

        $wynik = $this->uruchomReadBody($body, strlen($body));

        $this->assertSame(200, $wynik['status']);
        $this->assertSame(['nazwa' => 'Mocny Drop', 'liczba' => 2], $wynik['body']);
    }

    public function testPusteBodyZwracaPustaTablice(): void
    {
        $wynik = $this->uruchomReadBody('');

        $this->assertSame(200, $wynik['status']);
        $this->assertSame([], $wynik['body']);
    }

    public function testBodyDokladnie64KiBJestAkceptowane(): void
    {
        $body = '{"data":"' . str_repeat('a', self::MAX_BODY_BYTES - 11) . '"}';
        $this->assertSame(self::MAX_BODY_BYTES, strlen($body));

        $wynik = $this->uruchomReadBody($body, strlen($body));

        $this->assertSame(200, $wynik['status']);
        $this->assertSame(self::MAX_BODY_BYTES - 11, strlen($wynik['body']['data']));
    }

    public function testZadeklarowanyZbytDuzyBodyDaje413(): void
    {
        $wynik = $this->uruchomReadBody('{}', self::MAX_BODY_BYTES + 1);

        $this->assertSame(413, $wynik['status']);
        $this->assertSame('payload_too_large', $wynik['code']);
    }

    public function testZbytDuzyBodyBezContentLengthDaje413(): void
    {
        $body = '{"data":"' . str_repeat('a', self::MAX_BODY_BYTES) . '"}';

        $wynik = $this->uruchomReadBody($body);

        $this->assertSame(413, $wynik['status']);
        $this->assertSame('payload_too_large', $wynik['code']);
    }

    public function testZanizonyContentLengthNieOmijaLimitu(): void
    {
        $body = '{"data":"' . str_repeat('a', self::MAX_BODY_BYTES) . '"}';

        $wynik = $this->uruchomReadBody($body, 16);

        $this->assertSame(413, $wynik['status']);
        $this->assertSame('payload_too_large', $wynik['code']);
    }

    public function testBialeZnakiBezContentLengthNieOmijajaLimitu(): void
    {
        $wynik = $this->uruchomReadBody(str_repeat(' ', self::MAX_BODY_BYTES + 1));

        $this->assertSame(413, $wynik['status']);
        $this->assertSame('payload_too_large', $wynik['code']);
    }

    public function testBialeZnakiZZanizonymContentLengthNieOmijajaLimitu(): void
    {
        $wynik = $this->uruchomReadBody(str_repeat(' ', self::MAX_BODY_BYTES + 1), 16);

        $this->assertSame(413, $wynik['status']);
        $this->assertSame('payload_too_large', $wynik['code']);
    }

    public function testNiepoprawnyJsonZachowujeInvalidJson(): void
    {
        $wynik = $this->uruchomReadBody('{invalid');

        $this->assertSame(400, $wynik['status']);
        $this->assertSame('invalid_json', $wynik['code']);
    }

    private function uruchomReadBody(string $body, ?int $contentLength = null): array
    {
        $bootstrap = var_export(dirname(__DIR__) . '/backend/bootstrap.php', true);
        $skrypt = "<?php\n"
            . '$contentLength = getenv("TEST_CONTENT_LENGTH");' . "\n"
            . 'if ($contentLength === false) { unset($_SERVER["CONTENT_LENGTH"]); }'
            . 'else { $_SERVER["CONTENT_LENGTH"] = $contentLength; }' . "\n"
            . 'require ' . $bootstrap . ';' . "\n"
            . 'try { $body = \\MocnyDrop\\Json::readBody();'
            . '$response = ["status" => 200, "body" => $body]; }'
            . 'catch (\\MocnyDrop\\ApiException $e) {'
            . 'http_response_code($e->httpStatus());'
            . '$response = ["status" => http_response_code(), "code" => $e->errorCode()]; }'
            . 'echo json_encode($response, JSON_THROW_ON_ERROR);';
        $sciezka = tempnam(sys_get_temp_dir(), 'mocnydrop-json-');
        $this->assertNotFalse($sciezka, 'Nie udało się utworzyć skryptu testowego');
        file_put_contents($sciezka, $skrypt);

        try {
            $deskryptory = [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']];
            $srodowisko = getenv();
            $srodowisko['REDIRECT_STATUS'] = '1';
            $srodowisko['REQUEST_METHOD'] = 'POST';
            $srodowisko['CONTENT_TYPE'] = 'application/json';
            $srodowisko['CONTENT_LENGTH'] = (string) strlen($body);
            $srodowisko['SCRIPT_FILENAME'] = $sciezka;
            $srodowisko['SCRIPT_NAME'] = '/' . basename($sciezka);

            if ($contentLength === null) {
                unset($srodowisko['TEST_CONTENT_LENGTH']);
            } else {
                $srodowisko['TEST_CONTENT_LENGTH'] = (string) $contentLength;
            }

            $proces = proc_open([PHP_BINDIR . '/php-cgi', '-q', $sciezka], $deskryptory, $potoki, null, $srodowisko);
            $this->assertIsResource($proces, 'Nie udało się uruchomić procesu PHP CGI');

            fwrite($potoki[0], $body);
            fclose($potoki[0]);
            $stdout = (string) stream_get_contents($potoki[1]);
            $stderr = (string) stream_get_contents($potoki[2]);
            fclose($potoki[1]);
            fclose($potoki[2]);
            $exitCode = proc_close($proces);
        } finally {
            @unlink($sciezka);
        }

        $this->assertSame(0, $exitCode, $stderr . $stdout);
        $czesciOdpowiedzi = preg_split("~\r?\n\r?\n~", $stdout, 2);
        $this->assertIsArray($czesciOdpowiedzi);
        $wynik = json_decode($czesciOdpowiedzi[1] ?? $czesciOdpowiedzi[0], true, 512, JSON_THROW_ON_ERROR);
        $this->assertIsArray($wynik);

        return $wynik;
    }
}
