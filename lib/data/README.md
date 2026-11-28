The address directory is used for autocomplete in Saint Petersburg and the
Leningrad region. It lists public addresses, independent of tariff availability.

- [Индексы России](https://pochtovyindex.ru), [data snapshot of 16 November 2026](https://github.com/anpalcactus/russian-postal-codes/tree/a3fafcfbd1dfde67a74d8a3d6464a0801f3cade3/data), CC BY 4.0. The source combines Russian Post and Federal Tax Service KLADR data.
- The entries on [Магнитогорская Street](https://openaddress.ru/78/78000000000076000) with specific building identifiers supplement the postal record for the street using the public GAR data displayed there.

Each row consists of a street label, locality and explicit house identifiers.
The snapshot keeps only the two regions, joins street records to their
localities via postal codes, removes duplicate addresses, and omits ranges and
even/odd house rules. An empty house list means the snapshot identifies the
street only.
