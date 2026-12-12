<?php

declare(strict_types=1);

namespace MocnyDrop\Tests;

use MocnyDrop\Reel;
use MocnyDrop\Settings;

final class ReelTest extends TestCase
{
    public function testUstawieniaZwracajaDomyslnaKonfiguracje(): void
    {
        $this->assertSame(['dlugosc' => 60, 'indeks_wygranej' => 54], Reel::settings($this->db));
    }

    public function testUstawieniaPrzywracajaBezpiecznyZakres(): void
    {
        Fixtures::setting($this->db, Settings::KEY_REEL_LENGTH, '0');
        Fixtures::setting($this->db, Settings::KEY_REEL_WINNER_INDEX, '-5');

        $this->assertSame(['dlugosc' => 1, 'indeks_wygranej' => 0], Reel::settings($this->db));

        Fixtures::setting($this->db, Settings::KEY_REEL_LENGTH, '10');
        Fixtures::setting($this->db, Settings::KEY_REEL_WINNER_INDEX, '50');

        $this->assertSame(['dlugosc' => 10, 'indeks_wygranej' => 9], Reel::settings($this->db));
    }
}
