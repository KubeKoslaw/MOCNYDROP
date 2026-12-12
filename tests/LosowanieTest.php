<?php

declare(strict_types=1);

namespace MocnyDrop\Tests;

use MocnyDrop\Administrator;
use MocnyDrop\ApiException;
use MocnyDrop\FishingService;
use MocnyDrop\Losowanie;
use MocnyDrop\Przedmiot;
use MocnyDrop\TypLosowania;
use MocnyDrop\Uzytkownik;
use MocnyDrop\Wedka;

final class LosowanieTest extends TestCase
{
    public function testZapiszUzupelniaIdITworzyWiersz(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 100.0);
        $wedkaId = Fixtures::readmeWedka($this->db, 10.0);

        $pula = Wedka::wymagaj($wedkaId, $this->db)->pula($this->db);
        $przedmiot = Przedmiot::zPuli($pula[0]);

        $losowanie = new Losowanie(
            $gracz['id'],
            TypLosowania::Wedka,
            $przedmiot,
            date('Y-m-d H:i:s'),
            10.0,
            2.0,
            50.0,
            100.001,
            $wedkaId,
            0,
            $this->db
        );

        $this->assertSame(0, $losowanie->id, 'Przed zapisem id musi być zerem');

        $losowanie->zapisz();

        $this->assertTrue($losowanie->id > 0, 'zapisz() musi nadać id z bazy');

        $stmt = $this->db->prepare('SELECT typ, wynik_id, czas FROM historia_losowan WHERE id = ?');
        $stmt->execute([$losowanie->id]);
        $wpis = $stmt->fetch();

        $this->assertSame('wedka', (string) $wpis['typ'], 'Atrybut `typ` zapisany jako TypLosowania::Wedka');
        $this->assertSame($przedmiot->id, (int) $wpis['wynik_id'], 'Asocjacja Losowanie —wynik→ Przedmiot');
        $this->assertTrue((string) $wpis['czas'] !== '', 'Atrybut `czas` musi być zapisany');
    }

    public function testZapiszBezWynikuJestOdrzucany(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 100.0);

        $losowanie = new Losowanie($gracz['id'], TypLosowania::Wedka, null, '', 0.0, 0.0, 0.0, 0.0, 0, 0, $this->db);

        $this->assertThrows(
            ApiException::class,
            fn () => $losowanie->zapisz(),
            'Losowanie bez wyniku nie może trafić do historii',
            'no_result'
        );

        $this->assertSame(
            0,
            (int) $this->db->query('SELECT COUNT(*) FROM historia_losowan')->fetchColumn(),
            'Odrzucony zapis nie może zostawić wiersza'
        );
    }

    public function testWyliczRTPDzieliWygranePrzezKoszty(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 100.0);
        $przedmiot = Przedmiot::znajdz(
            Fixtures::przedmiot($this->db, Fixtures::wedka($this->db, 'Wędka', 5.0), 'Anchois', 'pospolita', 2.0),
            $this->db
        );

        foreach ([[5.0, 2.0], [5.0, 3.0]] as [$koszt, $wygrana]) {
            (new Losowanie($gracz['id'], TypLosowania::Wedka, $przedmiot, '', $koszt, $wygrana, 50.0, 100.0, 0, 0, $this->db))
                ->zapisz();
        }

        $losowanie = new Losowanie($gracz['id'], TypLosowania::Wedka, $przedmiot, '', 0.0, 0.0, 0.0, 0.0, 0, 0, $this->db);

        $this->assertFloat(0.5, $losowanie->wyliczRTP(), 'RTP = (2+3) / (5+5)');
    }

    public function testRtpBezKosztowZwracaZero(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 100.0);
        $losowanie = new Losowanie($gracz['id'], TypLosowania::Wedka, null, '', 0.0, 0.0, 0.0, 0.0, 0, 0, $this->db);

        $this->assertFloat(0.0, $losowanie->wyliczRTP(), 'Pusta historia = RTP 0.0');
        $this->assertFloat(
            0.0,
            Losowanie::rtpDlaTypu(TypLosowania::Skrzynka, $this->db),
            'Tryb bez losowań musi zwrócić 0.0, nie błąd'
        );
    }

    public function testRtpLiczySieOsobnoDlaKazdegoTypu(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 100.0);
        $przedmiot = Przedmiot::znajdz(
            Fixtures::przedmiot($this->db, Fixtures::wedka($this->db, 'Wędka', 5.0), 'Anchois', 'pospolita', 2.0),
            $this->db
        );

        (new Losowanie($gracz['id'], TypLosowania::Wedka, $przedmiot, '', 10.0, 5.0, 1.0, 1.0, 0, 0, $this->db))->zapisz();
        (new Losowanie($gracz['id'], TypLosowania::Skrzynka, $przedmiot, '', 10.0, 20.0, 1.0, 1.0, 0, 0, $this->db))->zapisz();

        $this->assertFloat(0.5, Losowanie::rtpDlaTypu(TypLosowania::Wedka, $this->db), 'RTP wędkowania');
        $this->assertFloat(2.0, Losowanie::rtpDlaTypu(TypLosowania::Skrzynka, $this->db), 'RTP skrzynek');
    }

    public function testHistoriaZwracaWpisyTegoGraczaZNowymiPolami(): void
    {
        $pierwszy = Fixtures::user($this->db, 'pierwszy', 100.0);
        $drugi = Fixtures::user($this->db, 'drugi', 100.0);

        $wedkaId = Fixtures::readmeWedka($this->db, 10.0);

        Fixtures::dajWedke($this->db, $pierwszy['id'], $wedkaId);
        Fixtures::dajWedke($this->db, $drugi['id'], $wedkaId);
        FishingService::cast($pierwszy['id'], $wedkaId, Fixtures::scriptedRandom([0.1]), $this->db);
        FishingService::cast($drugi['id'], $wedkaId, Fixtures::scriptedRandom([0.1]), $this->db);

        $historia = Losowanie::historia($pierwszy['id'], 10, $this->db);

        $this->assertCount(1, $historia, 'Historia nie może pokazywać losowań innych graczy');
        $this->assertSame('wedka', $historia[0]['typ'], 'Typ losowania (atrybut z diagramu)');
        $this->assertSame('Rzut wędką', $historia[0]['typ_nazwa'], 'Czytelna nazwa trybu');
        $this->assertTrue((string) $historia[0]['czas'] !== '', 'Czas losowania (atrybut z diagramu)');
        $this->assertTrue((int) $historia[0]['przedmiot_id'] > 0, 'Wynik jako Przedmiot (asocjacja z diagramu)');
        $this->assertTrue((string) $historia[0]['wedka'] !== '', 'Nazwa wędki w historii');
    }

    public function testRozbicieRzadkosciZwracaLiczniki(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 1000.0);
        $wedkaId = Fixtures::readmeWedka($this->db, 0.0);

        Fixtures::dajWedke($this->db, $gracz['id'], $wedkaId, 2);
        FishingService::cast($gracz['id'], $wedkaId, Fixtures::scriptedRandom([0.0]), $this->db);
        FishingService::cast($gracz['id'], $wedkaId, Fixtures::scriptedRandom([0.0]), $this->db);

        $rozbicie = Losowanie::rozbicieRzadkosci($gracz['id'], $this->db);

        $this->assertSame(2, $rozbicie['pospolita'], 'Dwa losowania poziomu Pospolita');
        $this->assertCount(1, $rozbicie, 'Tylko jeden poziom rzadkości został trafiony');
    }

    public function testHistoriaPrzycinaLimit(): void
    {
        $gracz = Fixtures::user($this->db, 'wedkarz', 1000.0);
        $wedkaId = Fixtures::readmeWedka($this->db, 0.0);

        Fixtures::dajWedke($this->db, $gracz['id'], $wedkaId, 5);

        for ($i = 0; $i < 5; $i++) {
            FishingService::cast($gracz['id'], $wedkaId, Fixtures::scriptedRandom([0.0]), $this->db);
        }

        $this->assertCount(2, Losowanie::historia($gracz['id'], 2, $this->db), 'limit=2 musi ciąć wynik');
        $this->assertCount(
            5,
            Losowanie::historia($gracz['id'], 999999, $this->db),
            'limit ponad 100 jest przycinany do 100, więc i tak mieszczą się wszystkie wpisy'
        );
    }

    public function testStatystykiMonitoringuPomijajaLosowaniaSpozaOkna(): void
    {
        $stary = Fixtures::user($this->db, 'stary', 0.0);
        $nowy = Fixtures::user($this->db, 'nowy', 0.0);
        $wedkaId = Fixtures::wedka($this->db, 'Wędka', 0.0);
        $mityczny = Fixtures::przedmiot($this->db, $wedkaId, 'Marlin', 'mityczna', 100.0);
        $pospolity = Fixtures::przedmiot($this->db, $wedkaId, 'Anchois', 'pospolita', 2.0);

        $this->dodajLosowanie($stary['id'], $mityczny, TypLosowania::Wedka, 1.0, 100.0);
        $this->dodajLosowanie($stary['id'], $mityczny, TypLosowania::Wedka, 1.0, 100.0);
        $pierwszeId = $this->dodajLosowanie($nowy['id'], $pospolity, TypLosowania::Skrzynka, 10.0, 2.0);
        $ostatnieId = $this->dodajLosowanie($nowy['id'], $pospolity, TypLosowania::Wedka, 20.0, 4.0);

        $statystyki = Losowanie::statystyki($this->db, 2);

        $this->assertSame(
            [
                'rozmiar' => 2,
                'maksymalny_rozmiar' => 5000,
                'od_id' => $pierwszeId,
                'do_id' => $ostatnieId,
            ],
            $statystyki['okno']
        );
        $this->assertSame(2, $statystyki['lacznie']['liczba_losowan']);
        $this->assertSame(1, $statystyki['lacznie']['liczba_graczy']);
        $this->assertFloat(30.0, $statystyki['lacznie']['suma_kosztow']);
        $this->assertFloat(6.0, $statystyki['lacznie']['suma_wyplat']);
        $this->assertFloat(0.2, $statystyki['lacznie']['rtp']);

        $typy = array_column($statystyki['wedlug_typu'], null, 'typ');
        $this->assertSame(1, $typy['wedka']['liczba_losowan']);
        $this->assertFloat(20.0, $typy['wedka']['suma_kosztow']);
        $this->assertFloat(4.0, $typy['wedka']['suma_wyplat']);
        $this->assertSame(1, $typy['skrzynka']['liczba_losowan']);
        $this->assertFloat(10.0, $typy['skrzynka']['suma_kosztow']);
        $this->assertFloat(2.0, $typy['skrzynka']['suma_wyplat']);

        $this->assertSame(['pospolita'], array_column($statystyki['rozbicie_rzadkosci'], 'kod'));
        $this->assertSame(2, $statystyki['rozbicie_rzadkosci'][0]['liczba']);
        $this->assertSame([4.0, 2.0], array_column($statystyki['najwieksze_wygrane'], 'wygrana_wartosc'));
        $this->assertSame(['nowy', 'nowy'], array_column($statystyki['najwieksze_wygrane'], 'login'));
    }

    public function testAlertySeriiIRtpPomijajaGraczySpozaOkna(): void
    {
        $stary = Fixtures::user($this->db, 'stary', 0.0);
        $nowy = Fixtures::user($this->db, 'nowy', 0.0);
        $wedkaId = Fixtures::wedka($this->db, 'Wędka', 0.0);
        $mityczny = Fixtures::przedmiot($this->db, $wedkaId, 'Marlin', 'mityczna', 100.0);

        foreach ([$stary, $nowy] as $gracz) {
            for ($i = 0; $i < 5; $i++) {
                $this->dodajLosowanie($gracz['id'], $mityczny, TypLosowania::Wedka, 1.0, 100.0);
            }
        }

        $wynik = Losowanie::podejrzaneSerie($this->db, 5);

        $this->assertSame(5, $wynik['progi']['okno_zdarzen']);
        $this->assertCount(2, $wynik['alerty']);
        $this->assertSame(['seria_wygranych', 'wysokie_rtp'], array_column($wynik['alerty'], 'typ_alertu'));
        $this->assertSame([$nowy['id'], $nowy['id']], array_column($wynik['alerty'], 'user_id'));
        $this->assertSame(5, $wynik['alerty'][1]['liczba_losowan']);
        $this->assertFloat(100.0, $wynik['alerty'][1]['wartosc']);
    }

    public function testOknoMonitoringuJestNormalizowane(): void
    {
        $this->assertSame(5000, Losowanie::statystyki($this->db)['okno']['rozmiar']);
        $this->assertSame(5000, Losowanie::podejrzaneSerie($this->db)['progi']['okno_zdarzen']);

        foreach ([[0, 1], [-10, 1], [1, 1], [5001, 5000]] as [$wejscie, $oczekiwane]) {
            $statystyki = Losowanie::statystyki($this->db, $wejscie);
            $alerty = Losowanie::podejrzaneSerie($this->db, $wejscie);

            $this->assertSame($oczekiwane, $statystyki['okno']['rozmiar']);
            $this->assertSame($oczekiwane, $alerty['progi']['okno_zdarzen']);
        }
    }

    public function testPelneRaportyNieUzywajaOknaMonitoringu(): void
    {
        $adminKonto = Fixtures::user($this->db, 'admin', 0.0, 'admin');
        $gracz = Fixtures::user($this->db, 'gracz', 0.0);
        $wedkaId = Fixtures::wedka($this->db, 'Wędka', 0.0);
        $przedmiot = Fixtures::przedmiot($this->db, $wedkaId, 'Anchois', 'pospolita', 2.0);
        $pierwszeId = $this->dodajLosowanie($gracz['id'], $przedmiot, TypLosowania::Wedka, 1.0, 100.0);
        $drugieId = $this->dodajLosowanie($gracz['id'], $przedmiot, TypLosowania::Skrzynka, 2.0, 3.0);

        $monitoring = Losowanie::statystyki($this->db, 1);
        $pelny = Losowanie::statystyki($this->db, null);

        $this->assertSame(1, $monitoring['lacznie']['liczba_losowan']);
        $this->assertSame(2, $pelny['lacznie']['liczba_losowan']);
        $this->assertFloat(3.0, $pelny['lacznie']['suma_kosztow']);
        $this->assertFloat(103.0, $pelny['lacznie']['suma_wyplat']);
        $this->assertSame([100.0, 3.0], array_column($pelny['najwieksze_wygrane'], 'wygrana_wartosc'));
        $this->assertNull($pelny['okno']);

        $admin = Administrator::zUzytkownika(Uzytkownik::znajdz($adminKonto['id'], $this->db), $this->db);
        $linie = preg_split('/\R/', trim($admin->eksportujRaport()));

        $this->assertCount(4, $linie);
        $this->assertSame((string) $pierwszeId, str_getcsv($linie[1])[0]);
        $this->assertSame((string) $drugieId, str_getcsv($linie[2])[0]);
    }

    public function testPodsumowanieGraczaZwracaZeraDlaPustejHistorii(): void
    {
        $gracz = Fixtures::user($this->db, 'nowicjusz', 100.0);

        $podsumowanie = Losowanie::podsumowanieGracza($gracz['id'], $this->db);

        $this->assertSame(0, $podsumowanie['liczba_losowan']);
        $this->assertSame(0, $podsumowanie['liczba_wygranych']);
        $this->assertSame(0, $podsumowanie['liczba_przegranych']);
        $this->assertFloat(0.0, $podsumowanie['skutecznosc_procent']);
        $this->assertFloat(0.0, $podsumowanie['suma_wygranych']);
        $this->assertFloat(0.0, $podsumowanie['suma_kosztow']);
        $this->assertFloat(0.0, $podsumowanie['bilans_laczny']);
        $this->assertFloat(0.0, $podsumowanie['srednia_wygrana']);
        $this->assertFloat(0.0, $podsumowanie['sredni_bilans']);
        $this->assertFloat(0.0, $podsumowanie['najwieksza_wygrana']);
        $this->assertFloat(0.0, $podsumowanie['rtp']);
        $this->assertNull($podsumowanie['najlepszy_drop']);
        $this->assertSame([], $podsumowanie['rzadkosci']);
    }

    public function testPodsumowanieGraczaLiczySumySrednieWygranePrzegraneIRekord(): void
    {
        $gracz = Fixtures::user($this->db, 'lowca', 100.0);
        $obcy = Fixtures::user($this->db, 'obcy', 100.0);
        $wedkaId = Fixtures::wedka($this->db, 'Wędka', 0.0);
        $pospolity = Fixtures::przedmiot($this->db, $wedkaId, 'Anchois', 'pospolita', 3.0, null, 'anchovy.png');
        $mityczny = Fixtures::przedmiot($this->db, $wedkaId, 'Złoty Karp', 'mityczna', 45.0, null, 'golden_carp.png');

        $this->dodajLosowanie($gracz['id'], $mityczny, TypLosowania::Wedka, 10.0, 45.0);
        $this->dodajLosowanie($gracz['id'], $pospolity, TypLosowania::Skrzynka, 10.0, 3.0);
        (new Losowanie(
            $gracz['id'],
            TypLosowania::Wedka,
            Przedmiot::znajdz($pospolity, $this->db),
            '',
            5.0,
            0.0,
            1.0,
            1.0,
            0,
            0,
            $this->db,
            0,
            false
        ))->zapisz();
        $this->dodajLosowanie($obcy['id'], $mityczny, TypLosowania::Wedka, 1.0, 999.0);

        $podsumowanie = Losowanie::podsumowanieGracza($gracz['id'], $this->db);

        $this->assertSame(3, $podsumowanie['liczba_losowan']);
        $this->assertSame(1, $podsumowanie['liczba_wygranych']);
        $this->assertSame(2, $podsumowanie['liczba_przegranych']);
        $this->assertFloat(33.3, $podsumowanie['skutecznosc_procent']);
        $this->assertFloat(48.0, $podsumowanie['suma_wygranych']);
        $this->assertFloat(25.0, $podsumowanie['suma_kosztow']);
        $this->assertFloat(23.0, $podsumowanie['bilans_laczny']);
        $this->assertFloat(16.0, $podsumowanie['srednia_wygrana']);
        $this->assertFloat(7.67, $podsumowanie['sredni_bilans']);
        $this->assertFloat(45.0, $podsumowanie['najwieksza_wygrana']);
        $this->assertFloat(1.92, $podsumowanie['rtp']);
        $this->assertSame('Złoty Karp', $podsumowanie['najlepszy_drop']['nazwa']);
        $this->assertFloat(45.0, $podsumowanie['najlepszy_drop']['wygrana_wartosc']);
        $this->assertSame(['pospolita', 'mityczna'], array_column($podsumowanie['rzadkosci'], 'kod'));
        $this->assertSame([1, 1], array_column($podsumowanie['rzadkosci'], 'liczba'));
    }

    private function dodajLosowanie(
        int $userId,
        int $przedmiotId,
        TypLosowania $typ,
        float $koszt,
        float $wygrana
    ): int {
        $losowanie = new Losowanie(
            $userId,
            $typ,
            Przedmiot::znajdz($przedmiotId, $this->db),
            '',
            $koszt,
            $wygrana,
            1.0,
            1.0,
            0,
            0,
            $this->db
        );
        $losowanie->zapisz();

        return $losowanie->id;
    }
}
