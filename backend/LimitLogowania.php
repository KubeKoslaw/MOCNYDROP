<?php

declare(strict_types=1);

namespace MocnyDrop;

use PDO;

final class LimitLogowania
{
    public const MAKSYMALNA_LICZBA_PROB = 5;
    public const OKRES_SEKUND = 900;

    public function __construct(private readonly PDO $db)
    {
    }

    public function czyPrzekroczony(string $login, string $ip): bool
    {
        $this->posprzatajWygasle();

        $stmt = $this->db->prepare(
            'SELECT COUNT(*)
             FROM proby_logowania
             WHERE login_znormalizowany = ? AND ip = ? AND created_at >= ?'
        );
        $stmt->execute([self::normalizujLogin($login), trim($ip), $this->progCzasu()]);

        return (int) $stmt->fetchColumn() >= self::MAKSYMALNA_LICZBA_PROB;
    }

    public function zarejestrujPorazke(string $login, string $ip): void
    {
        $stmt = $this->db->prepare(
            'INSERT INTO proby_logowania (login_znormalizowany, ip) VALUES (?, ?)'
        );
        $stmt->execute([self::normalizujLogin($login), trim($ip)]);
    }

    public function wyczysc(string $login, string $ip): void
    {
        $stmt = $this->db->prepare(
            'DELETE FROM proby_logowania WHERE login_znormalizowany = ? AND ip = ?'
        );
        $stmt->execute([self::normalizujLogin($login), trim($ip)]);
    }

    private function posprzatajWygasle(): void
    {
        $stmt = $this->db->prepare('DELETE FROM proby_logowania WHERE created_at < ?');
        $stmt->execute([$this->progCzasu()]);
    }

    private function progCzasu(): string
    {
        return date('Y-m-d H:i:s', time() - self::OKRES_SEKUND);
    }

    private static function normalizujLogin(string $login): string
    {
        return strtolower(trim($login));
    }
}
