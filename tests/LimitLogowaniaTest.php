<?php

declare(strict_types=1);

namespace MocnyDrop\Tests;

use MocnyDrop\ApiException;
use MocnyDrop\LimitLogowania;
use MocnyDrop\OauthKod;
use MocnyDrop\Token;

final class LimitLogowaniaTest extends TestCase
{
    private const IP = '203.0.113.10';

    private bool $ipIstnial = false;
    private ?string $poprzedniIp = null;

    protected function setUp(): void
    {
        parent::setUp();

        $this->ipIstnial = array_key_exists('REMOTE_ADDR', $_SERVER);
        $this->poprzedniIp = isset($_SERVER['REMOTE_ADDR']) ? (string) $_SERVER['REMOTE_ADDR'] : null;
        $_SERVER['REMOTE_ADDR'] = self::IP;
    }

    protected function tearDown(): void
    {
        if ($this->ipIstnial) {
            $_SERVER['REMOTE_ADDR'] = $this->poprzedniIp;
        } else {
            unset($_SERVER['REMOTE_ADDR']);
        }

        parent::tearDown();
    }

    public function testPieciuPorazekBlokujeNawetPoprawneHaslo(): void
    {
        Fixtures::user($this->db, 'gracz', 0.0);

        for ($proba = 0; $proba < LimitLogowania::MAKSYMALNA_LICZBA_PROB; $proba++) {
            $this->assertThrows(
                ApiException::class,
                fn (): OauthKod => Token::autoryzuj('gracz', 'zlehaslo99', $this->db),
                'Pierwsze pięć błędnych haseł zwraca zwykły błąd danych logowania',
                'invalid_credentials'
            );
        }

        $blad = $this->assertThrows(
            ApiException::class,
            fn (): OauthKod => Token::autoryzuj('gracz', 'haslo1234', $this->db),
            'Po przekroczeniu limitu nawet poprawne hasło jest odrzucane',
            'login_rate_limited'
        );

        $this->assertSame(429, $blad->httpStatus(), 'Limit logowania zwraca HTTP 429');
        $this->assertSame(5, $this->liczbaProb('gracz'), 'Odrzucone żądanie nie zwiększa licznika');
        $this->assertSame(0, (int) $this->db->query('SELECT COUNT(*) FROM oauth_kody')->fetchColumn());
    }

    public function testLimitJestOsobnyDlaParyLoginIIp(): void
    {
        $gracz = Fixtures::user($this->db, 'gracz', 0.0);
        $inny = Fixtures::user($this->db, 'inny', 0.0);
        $this->zarejestrujPieciuPorazek('gracz');

        $_SERVER['REMOTE_ADDR'] = '203.0.113.11';
        $kodZInnegoIp = Token::autoryzuj('gracz', 'haslo1234', $this->db);
        $this->assertSame($gracz['id'], $kodZInnegoIp->userId, 'Inne IP ma osobny licznik');

        $_SERVER['REMOTE_ADDR'] = self::IP;
        $kodInnegoLoginu = Token::autoryzuj('inny', 'haslo1234', $this->db);
        $this->assertSame($inny['id'], $kodInnegoLoginu->userId, 'Inny login ma osobny licznik');

        $this->assertThrows(
            ApiException::class,
            fn (): OauthKod => Token::autoryzuj('gracz', 'haslo1234', $this->db),
            'Pierwotna para login+IP pozostaje zablokowana',
            'login_rate_limited'
        );
    }

    public function testNormalizacjaLoginuLaczyWielkoscLiterIOdstepy(): void
    {
        Fixtures::user($this->db, 'gracz', 0.0);

        foreach (['gracz', 'GRACZ', ' gracz ', 'GrAcz', 'GRACZ '] as $login) {
            $this->assertThrows(
                ApiException::class,
                fn (): OauthKod => Token::autoryzuj($login, 'zlehaslo99', $this->db),
                'Każdy wariant loginu zlicza nieudaną próbę',
                'invalid_credentials'
            );
        }

        $this->assertThrows(
            ApiException::class,
            fn (): OauthKod => Token::autoryzuj('gracz', 'haslo1234', $this->db),
            'Warianty wielkości liter i odstępów nie omijają limitu',
            'login_rate_limited'
        );
        $this->assertSame('gracz', $this->db->query('SELECT DISTINCT login_znormalizowany FROM proby_logowania')->fetchColumn());
    }

    public function testWygasleProbySaUsuwaneINieBlokujaLogowania(): void
    {
        Fixtures::user($this->db, 'gracz', 0.0);
        $this->zarejestrujPieciuPorazek('gracz');
        $this->db->exec("UPDATE proby_logowania SET created_at = datetime('now', '-16 minutes')");

        $limit = new LimitLogowania($this->db);
        $limit->zarejestrujPorazke('inny', self::IP);

        Token::autoryzuj('gracz', 'haslo1234', $this->db);

        $this->assertSame(0, $this->liczbaProb('gracz'), 'Wygasłe próby są usuwane przy logowaniu');
        $this->assertSame(1, $this->liczbaProb('inny'), 'Sprzątanie zachowuje nieprzedawnione próby');
    }

    public function testPoprawneLogowanieCzysciPoprzedniePorazki(): void
    {
        Fixtures::user($this->db, 'gracz', 0.0);

        for ($seria = 0; $seria < 2; $seria++) {
            for ($proba = 0; $proba < 4; $proba++) {
                $this->assertThrows(
                    ApiException::class,
                    fn (): OauthKod => Token::autoryzuj('gracz', 'zlehaslo99', $this->db),
                    'Cztery porażki nie włączają jeszcze limitu',
                    'invalid_credentials'
                );
            }

            Token::autoryzuj('gracz', 'haslo1234', $this->db);
            $this->assertSame(0, $this->liczbaProb('gracz'), 'Sukces czyści licznik pary login+IP');
        }

        $this->assertSame(2, (int) $this->db->query('SELECT COUNT(*) FROM oauth_kody')->fetchColumn());
    }

    public function testNieznanyLoginIZleHasloMajaTenSamBladISaZliczane(): void
    {
        Fixtures::user($this->db, 'gracz', 0.0);

        $zleHaslo = $this->assertThrows(
            ApiException::class,
            fn (): OauthKod => Token::autoryzuj('gracz', 'zlehaslo99', $this->db),
            'Błędne hasło jest odrzucane',
            'invalid_credentials'
        );
        $nieznanyLogin = $this->assertThrows(
            ApiException::class,
            fn (): OauthKod => Token::autoryzuj('nieznany', 'zlehaslo99', $this->db),
            'Nieznany login jest odrzucany tak samo',
            'invalid_credentials'
        );

        $this->assertSame($zleHaslo->getMessage(), $nieznanyLogin->getMessage());
        $this->assertSame($zleHaslo->httpStatus(), $nieznanyLogin->httpStatus());
        $this->assertSame(1, $this->liczbaProb('gracz'), 'Błędne hasło trafia do licznika');
        $this->assertSame(1, $this->liczbaProb('nieznany'), 'Nieznany login trafia do licznika');
    }

    private function zarejestrujPieciuPorazek(string $login): void
    {
        $limit = new LimitLogowania($this->db);

        for ($proba = 0; $proba < LimitLogowania::MAKSYMALNA_LICZBA_PROB; $proba++) {
            $limit->zarejestrujPorazke($login, self::IP);
        }
    }

    private function liczbaProb(string $login): int
    {
        $stmt = $this->db->prepare('SELECT COUNT(*) FROM proby_logowania WHERE login_znormalizowany = ?');
        $stmt->execute([strtolower(trim($login))]);

        return (int) $stmt->fetchColumn();
    }
}
