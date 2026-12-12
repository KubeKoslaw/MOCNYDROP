<?php

declare(strict_types=1);

namespace MocnyDrop\Tests;

use MocnyDrop\Administrator;
use MocnyDrop\Portfel;
use MocnyDrop\Uzytkownik;
use PDOException;

final class AdministratorTest extends TestCase
{
    public function testKorektaSaldoIAudytZapisywaneSaRazem(): void
    {
        $admin = $this->administrator();
        $konto = Fixtures::user($this->db, 'gracz', 10.0);
        $uzytkownik = Uzytkownik::znajdz($konto['id'], $this->db);

        $admin->korygujSaldo($uzytkownik, 5.0);

        $this->assertFloat(15.0, Portfel::dlaUzytkownika($konto['id'], $this->db)->saldo);
        $this->assertSame(
            1,
            (int) $this->db->query("SELECT COUNT(*) FROM log_audytowy WHERE akcja = 'korekta_saldo'")->fetchColumn()
        );
    }

    public function testBladAudytuWycofujeKorekteSaldo(): void
    {
        $admin = $this->administrator();
        $konto = Fixtures::user($this->db, 'gracz', 10.0);
        $uzytkownik = Uzytkownik::znajdz($konto['id'], $this->db);

        $this->db->exec(
            "CREATE TRIGGER odrzuc_korekte_saldo
             BEFORE INSERT ON log_audytowy
             WHEN NEW.akcja = 'korekta_saldo'
             BEGIN
                 SELECT RAISE(ABORT, 'Wymuszony błąd audytu');
             END"
        );

        $this->assertThrows(
            PDOException::class,
            fn () => $admin->korygujSaldo($uzytkownik, 5.0),
            'Błąd zapisu audytu musi przerwać operację'
        );

        $this->assertFloat(10.0, Portfel::dlaUzytkownika($konto['id'], $this->db)->saldo);
        $this->assertSame(0, (int) $this->db->query('SELECT COUNT(*) FROM log_audytowy')->fetchColumn());
    }

    public function testRaportNeutralizujeFormulyWLoginie(): void
    {
        $admin = $this->administrator();
        $konto = Fixtures::user($this->db, '-1-2', 0.0);
        $wedka = Fixtures::wedka($this->db, 'Wędka', 0.0);
        $przedmiot = Fixtures::przedmiot($this->db, $wedka, 'Anchois', 'pospolita', 2.0);

        $this->db->prepare(
            'INSERT INTO historia_losowan
                (user_id, typ, wynik_id, koszt, wygrana_wartosc, waga_wylosowana, suma_wag)
             VALUES (?, ?, ?, ?, ?, ?, ?)'
        )->execute([$konto['id'], 'wedka', $przedmiot, 1.0, 2.0, 1.0, 1.0]);

        $linie = preg_split('/\R/', trim($admin->eksportujRaport()));
        $wiersz = str_getcsv($linie[1], ',', '"', '');

        $this->assertSame("'-1-2", $wiersz[3]);
    }

    private function administrator(): Administrator
    {
        $konto = Fixtures::user($this->db, 'admin', 0.0, 'admin');

        return Administrator::zUzytkownika(Uzytkownik::znajdz($konto['id'], $this->db), $this->db);
    }
}
