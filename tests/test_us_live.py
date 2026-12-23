"""Monitor ao vivo: séries dos EUA da ECO no fred.json. Sem rede."""
import live_watch as L

def test_fred_eco_series():
    for s in ('HSN1F', 'ICSA', 'INDPRO', 'PCEPILFE', 'A191RL1Q225SBEA'):
        assert s in L.FRED_ECO
    assert L.FRED_ECO['PCEPILFE'] >= 14  # var. em 12 meses precisa de 13 meses
    assert L.parse_fred({'observations': [{'date': '2026-11-01', 'value': '562'}, {'date': '2026-10-01', 'value': '632'}]}, 4) == [['2026-10-01', 632.0], ['2026-11-01', 562.0]]
