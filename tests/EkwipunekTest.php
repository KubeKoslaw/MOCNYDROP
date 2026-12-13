<?php

declare(strict_types=1);

namespace MocnyDrop\Tests;

use MocnyDrop\ApiException;
use MocnyDrop\FishingService;
use MocnyDrop\Ekwipunek;
use MocnyDrop\Portfel;

final class EkwipunekTest extends TestCase
{
    public function testZlowionyPrzedmiotPojawiaSieWEkwipunku(): void
    {
        $gracz = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);

        $ekwipunek = (new Ekwipunek($gracz['id'], $this->db))->lista();

        $this->assertCount(1, $ekwipunek, 'Po jednym zarzucie w ekwipunku jest jedna ryba');

        $ryba = $ekwipunek[0];

        $this->assertSame('Anchois', $ryba['nazwa'], 'Nazwa złowionej przedmioty');
        $this->assertSame('Pospolita', $ryba['rzadkosc'], 'Nazwa poziomu rzadkości');
        $this->assertSame('pospolita', $ryba['rzadkosc_kod'], 'Kod poziomu rzadkości');
        $this->assertSame('#94a3b8', $ryba['kolor'], 'Kolor rzadkości dla frontendu');
        $this->assertFloat(25.0, (float) $ryba['wartosc'], 'Wartość przedmioty');
        $this->assertSame('assets/icons/anchovy.png', $ryba['ikona'], 'Ikona jako ścieżka URL do assets/icons/');
        $this->assertFalse($ryba['sprzedany'], 'Nowo złowiona ryba nie jest sprzedana');
        $this->assertNotNull($ryba['data_nabycia'], 'Data połowu musi być zapisana');
    }

    public function testSprzedazDopisujeMonetyDoSalda(): void
    {
        $gracz = $this->graczZPrzedmiotem(100.0, 25.0, 10.0);

        $ekwipunek = (new Ekwipunek($gracz['id'], $this->db))->lista();
        $saldoPrzed = Portfel::dlaUzytkownika($gracz['id'], $this->db)->saldo;

        $wynik = (new Ekwipunek($gracz['id'], $this->db))->sprzedajWpis((int) $ekwipunek[0]['ekwipunek_id']);

        $this->assertTrue((bool) $wynik['success'], 'Udanna sprzedaż zwraca success=true');
        $this->assertFloat(25.0, (float) $wynik['otrzymane_monety'], 'Kwota ze sprzedaży');
        $this->assertFloat($saldoPrzed + 25.0, (float) $wynik['nowe_saldo'], 'Saldo po sprzedaży w odpowiedzi');
        $this->assertFloat($saldoPrzed + 25.0, Portfel::dlaUzytkownika($gracz['id'], $this->db)->saldo, 'Saldo w bazie po sprzedaży');
        $this->assertSame('Anchois', $wynik['sprzedany_przedmiot']['nazwa'], 'Nazwa sprzedanej przedmioty w odpowiedzi');
    }

    public function testSprzedanyPrzedmiotZnikaZListy(): void
    {
        $gracz = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);

        $ekwipunekId = (int) (new Ekwipunek($gracz['id'], $this->db))->lista()[0]['ekwipunek_id'];

        (new Ekwipunek($gracz['id'], $this->db))->sprzedajWpis($ekwipunekId);

        $this->assertCount(0, (new Ekwipunek($gracz['id'], $this->db))->lista(), 'Domyślna lista nie pokazuje przedmiotów sprzedanych');
        $this->assertCount(1, (new Ekwipunek($gracz['id'], $this->db))->lista(true), 'Z flagą z_sprzedanymi ryba nadal jest widoczna');

        $sprzedane = (new Ekwipunek($gracz['id'], $this->db))->lista(true);

        $this->assertTrue($sprzedane[0]['sprzedany'], 'Flaga sprzedaży musi być ustawiona');
        $this->assertNotNull($sprzedane[0]['sprzedano_kiedy'], 'Data sprzedaży musi zostać zapisana');
    }

    public function testPodwojnaSprzedazJestOdrzucana(): void
    {
        $gracz = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);

        $ekwipunekId = (int) (new Ekwipunek($gracz['id'], $this->db))->lista()[0]['ekwipunek_id'];

        (new Ekwipunek($gracz['id'], $this->db))->sprzedajWpis($ekwipunekId);
        $saldoPoPierwszej = Portfel::dlaUzytkownika($gracz['id'], $this->db)->saldo;

        $this->assertThrows(
            ApiException::class,
            fn (): array => (new Ekwipunek($gracz['id'], $this->db))->sprzedajWpis($ekwipunekId),
            'Druga sprzedaż tej samej przedmioty powinna być odrzucona',
            'already_sold'
        );

        $this->assertFloat($saldoPoPierwszej, Portfel::dlaUzytkownika($gracz['id'], $this->db)->saldo, 'Saldo nie może wzrosnąć po drugiej sprzedaży');
    }

    public function testSprzedazCudzejRybyJestOdrzucana(): void
    {
        $wlasciciel = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);
        $oszust = Fixtures::user($this->db, 'oszust', 10.0);

        $ekwipunekId = (int) (new Ekwipunek($wlasciciel['id'], $this->db))->lista()[0]['ekwipunek_id'];

        $this->assertThrows(
            ApiException::class,
            fn (): array => (new Ekwipunek($oszust['id'], $this->db))->sprzedajWpis($ekwipunekId),
            'Sprzedaż cudzej przedmioty powinna być odrzucona',
            'item_not_found'
        );

        $this->assertFloat(10.0, Portfel::dlaUzytkownika($oszust['id'], $this->db)->saldo, 'Oszust nie może dostać monet');
        $this->assertCount(1, (new Ekwipunek($wlasciciel['id'], $this->db))->lista(), 'Przedmiot musi zostać u właściciela');
    }

    public function testSprzedazNieistniejacejRybyJestOdrzucana(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 100.0);

        $this->assertThrows(
            ApiException::class,
            fn (): array => (new Ekwipunek($gracz['id'], $this->db))->sprzedajWpis(999999),
            'Sprzedaż nieistniejącego wpisu powinna być odrzucona',
            'item_not_found'
        );
    }

    public function testCenaSprzedazyNieZalezyOdAktualnejWartosciRyby(): void
    {
        $gracz = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);

        $ekwipunekId = (int) (new Ekwipunek($gracz['id'], $this->db))->lista()[0]['ekwipunek_id'];

        $this->db->exec('UPDATE przedmioty SET wartosc = 1.0');

        $wynik = (new Ekwipunek($gracz['id'], $this->db))->sprzedajWpis($ekwipunekId);

        $this->assertFloat(25.0, (float) $wynik['otrzymane_monety'], 'Gracz musi dostać cenę z chwili połowu, nie aktualną z katalogu');
    }

    public function testPodsumowanieLiczyLiczbeIWartosc(): void
    {
        $gracz = Fixtures::user($this->db, 'kolekcjoner', 1000.0);
        $wedka = Fixtures::wedka($this->db, 'Wędka', 0.0);

        Fixtures::przedmiot($this->db, $wedka, 'Anchois', 'pospolita', 2.0, null, 'anchovy.png');
        Fixtures::przedmiot($this->db, $wedka, 'Jesiotr', 'niesamowita', 400.0, null, 'sturgeon.png');

        Fixtures::dajWedke($this->db, $gracz['id'], $wedka, 2);
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.5]));
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.99]));

        $podsumowanie = (new Ekwipunek($gracz['id'], $this->db))->podsumowanie();

        $this->assertSame(2, $podsumowanie['liczba_przedmiotow'], 'Liczba przedmiotów w ekwipunku');
        $this->assertFloat(402.0, (float) $podsumowanie['laczna_wartosc'], 'Łączna wartość = 2.0 + 400.0');
    }

    public function testEkwipunekJestSortowanyOdNajrzadszych(): void
    {
        $gracz = Fixtures::user($this->db, 'kolekcjoner', 1000.0);
        $wedka = Fixtures::wedka($this->db, 'Wędka', 0.0);

        Fixtures::przedmiot($this->db, $wedka, 'Anchois', 'pospolita', 2.0, null, 'anchovy.png');
        Fixtures::przedmiot($this->db, $wedka, 'Jesiotr', 'niesamowita', 400.0, null, 'sturgeon.png');

        Fixtures::dajWedke($this->db, $gracz['id'], $wedka, 2);
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.5]));
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.99]));

        $ekwipunek = (new Ekwipunek($gracz['id'], $this->db))->lista();

        $this->assertSame('niesamowita', $ekwipunek[0]['rzadkosc_kod'], 'Pierwsza musi być ryba najrzadsza');
        $this->assertSame('pospolita', $ekwipunek[1]['rzadkosc_kod'], 'Ostatnia musi być ryba najczęstsza');
    }

    public function testPustyEkwipunek(): void
    {
        $gracz = Fixtures::user($this->db, 'nowicjusz', 100.0);

        $this->assertCount(0, (new Ekwipunek($gracz['id'], $this->db))->lista(), 'Nowy gracz nie ma jeszcze przedmiotów');

        $podsumowanie = (new Ekwipunek($gracz['id'], $this->db))->podsumowanie();

        $this->assertSame(0, $podsumowanie['liczba_przedmiotow'], 'Liczba przedmiotów u nowego gracza');
        $this->assertFloat(0.0, (float) $podsumowanie['laczna_wartosc'], 'Wartość ekwipunku u nowego gracza');
    }

    public function testSprzedajWpisySprzedajeWybranePrzedmiotyIDopisujeMonety(): void
    {
        $gracz = Fixtures::user($this->db, 'handlarz', 100.0);
        $obcy = Fixtures::user($this->db, 'obcy', 100.0);
        $wedka = Fixtures::wedka($this->db, 'Wędka', 0.0);

        Fixtures::przedmiot($this->db, $wedka, 'Anchois', 'pospolita', 3.0, null, 'anchovy.png');
        Fixtures::przedmiot($this->db, $wedka, 'Płoć', 'przecietna', 8.0, null, 'roach.png');
        Fixtures::przedmiot($this->db, $wedka, 'Jesiotr', 'niesamowita', 400.0, null, 'sturgeon.png');

        Fixtures::dajWedke($this->db, $gracz['id'], $wedka, 3);
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.1]));
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.85]));
        FishingService::cast($gracz['id'], $wedka, Fixtures::scriptedRandom([0.99]));

        Fixtures::dajWedke($this->db, $obcy['id'], $wedka, 1);
        FishingService::cast($obcy['id'], $wedka, Fixtures::scriptedRandom([0.1]));

        $ekwipunekGracza = new Ekwipunek($gracz['id'], $this->db);
        $lista = $ekwipunekGracza->lista();
        $obcyLista = (new Ekwipunek($obcy['id'], $this->db))->lista();

        $oczekiwanaKwota = round((float) $lista[1]['wartosc'] + (float) $lista[2]['wartosc'], 2);
        $pozostalaWartosc = round((float) $lista[0]['wartosc'], 2);
        $doSprzedazy = [(int) $lista[1]['ekwipunek_id'], (int) $lista[2]['ekwipunek_id'], (int) $obcyLista[0]['ekwipunek_id']];
        $wynik = $ekwipunekGracza->sprzedajWpisy($doSprzedazy);

        $this->assertTrue((bool) $wynik['success']);
        $this->assertSame(2, $wynik['liczba_sprzedanych']);
        $this->assertFloat($oczekiwanaKwota, (float) $wynik['otrzymane_monety']);
        $this->assertFloat(100.0 + $oczekiwanaKwota, (float) $wynik['nowe_saldo']);
        $this->assertFloat(100.0 + $oczekiwanaKwota, Portfel::dlaUzytkownika($gracz['id'], $this->db)->saldo);
        $this->assertCount(1, $wynik['ekwipunek']);
        $this->assertSame((int) $lista[0]['ekwipunek_id'], (int) $wynik['ekwipunek'][0]['ekwipunek_id']);
        $this->assertSame(1, $wynik['podsumowanie']['liczba_przedmiotow']);
        $this->assertFloat($pozostalaWartosc, (float) $wynik['podsumowanie']['laczna_wartosc']);

        $wszystkie = $ekwipunekGracza->lista(true);
        $sprzedane = array_values(array_filter($wszystkie, static fn (array $r): bool => $r['sprzedany'] === true));
        $this->assertCount(2, $sprzedane);
        $this->assertNotNull($sprzedane[0]['sprzedano_kiedy']);
        $this->assertCount(1, (new Ekwipunek($obcy['id'], $this->db))->lista(), 'Przedmiot innego gracza pozostaje nietknięty');
    }

    public function testSprzedajWpisyOdrzucaPustaListeJuzSprzedaneLubCudzePrzedmioty(): void
    {
        $wlasciciel = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);
        $oszust = Fixtures::user($this->db, 'oszust', 10.0);
        $wlasnyId = (int) (new Ekwipunek($wlasciciel['id'], $this->db))->lista()[0]['ekwipunek_id'];

        $this->assertThrows(
            ApiException::class,
            fn (): array => (new Ekwipunek($oszust['id'], $this->db))->sprzedajWpisy([]),
            'Pusta lista ID musi zostać odrzucona',
            'invalid_ids'
        );

        $this->assertThrows(
            ApiException::class,
            fn (): array => (new Ekwipunek($oszust['id'], $this->db))->sprzedajWpisy([$wlasnyId, 999999]),
            'Próba sprzedaży cudzych lub nieistniejących przedmiotów musi zwrócić item_not_found',
            'item_not_found'
        );

        (new Ekwipunek($wlasciciel['id'], $this->db))->sprzedajWpisy([$wlasnyId]);

        $this->assertThrows(
            ApiException::class,
            fn (): array => (new Ekwipunek($wlasciciel['id'], $this->db))->sprzedajWpisy([$wlasnyId]),
            'Ponowna sprzedaż już sprzedanego wpisu musi zostać odrzucona',
            'item_not_found'
        );

        $this->assertFloat(10.0, Portfel::dlaUzytkownika($oszust['id'], $this->db)->saldo);
        $this->assertFloat(125.0, Portfel::dlaUzytkownika($wlasciciel['id'], $this->db)->saldo);
    }

    public function testSprzedajWpisyFiltrujeNapisyDuplikatyIOdrzucaPonad200(): void
    {
        $gracz = $this->graczZPrzedmiotem(100.0, 25.0, 0.0);
        $ekwipunek = new Ekwipunek($gracz['id'], $this->db);
        $id = (int) $ekwipunek->lista()[0]['ekwipunek_id'];

        $wynik = $ekwipunek->sprzedajWpisy([(string) $id, $id, -5, 0, 'abc']);

        $this->assertSame(1, $wynik['liczba_sprzedanych']);
        $this->assertSame([$id], $wynik['sprzedane_ids']);
        $this->assertFloat(25.0, (float) $wynik['otrzymane_monety']);
        $this->assertFloat(125.0, (float) $wynik['nowe_saldo']);

        $this->assertThrows(
            ApiException::class,
            fn (): array => $ekwipunek->sprzedajWpisy(range(1, 201)),
            'Partia powyżej 200 pozycji musi zostać odrzucona',
            'too_many_items'
        );
    }

    public function testApiInventoryPostOdrzucaNieznanaAkcjeIBrakTablicyId(): void
    {
        $nieznana = $this->uruchomApiInventoryPost('{"akcja":"usun","ekwipunek_ids":[1]}');
        $this->assertFalse((bool) $nieznana['success']);
        $this->assertSame('invalid_action', $nieznana['kod']);

        $zlaTablica = $this->uruchomApiInventoryPost('{"akcja":"sprzedaj","ekwipunek_ids":"1"}');
        $this->assertFalse((bool) $zlaTablica['success']);
        $this->assertSame('invalid_ids', $zlaTablica['kod']);
    }

    private function uruchomApiInventoryPost(string $body): array
    {
        $bootstrap = var_export(dirname(__DIR__) . '/backend/bootstrap.php', true);
        $endpoint = var_export(dirname(__DIR__) . '/api/inventory.php', true);
        $skrypt = "<?php\n"
            . 'require ' . $bootstrap . ";\n"
            . '$db = \\MocnyDrop\\Database::openMemory();' . "\n"
            . '\\MocnyDrop\\Database::setConnection($db);' . "\n"
            . '$u = \\MocnyDrop\\Uzytkownik::utworz("inv_tester", "inv@example.com", "Haslo1234", $db);' . "\n"
            . '$u->zarejestruj();' . "\n"
            . '$token = \\MocnyDrop\\Token::wystaw($u, $db);' . "\n"
            . '$_SERVER["REQUEST_METHOD"] = "POST";' . "\n"
            . '$_SERVER["CONTENT_TYPE"] = "application/json";' . "\n"
            . '$_SERVER["HTTP_AUTHORIZATION"] = "Bearer " . $token->token;' . "\n"
            . 'require ' . $endpoint . ";\n";

        $sciezka = tempnam(sys_get_temp_dir(), 'mocnydrop-inv-');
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
        $czesci = preg_split("~\r?\n\r?\n~", $stdout, 2);
        $this->assertIsArray($czesci);
        $wynik = json_decode($czesci[1] ?? $czesci[0], true, 512, JSON_THROW_ON_ERROR);
        $this->assertIsArray($wynik);

        return $wynik;
    }

    private function graczZPrzedmiotem(float $saldo, float $wartoscPrzedmiotu, float $kosztUzycia): array
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', $saldo);
        $wedka = Fixtures::wedka($this->db, 'Wędka testowa', $kosztUzycia);

        Fixtures::przedmiot($this->db, $wedka, 'Anchois', 'pospolita', $wartoscPrzedmiotu, null, 'anchovy.png');

        Fixtures::dajWedke($this->db, $gracz['id'], $wedka);
        FishingService::cast($gracz['id'], $wedka);

        return $gracz;
    }
}
