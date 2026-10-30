"""Platform merchant catalog and signed QR payloads.

Catalog entries are demo candidates for India travel (hotels, lodges, airlines,
cabs). Real provider MIDs are never invented — provider_merchant_id stays null
until known. MCC values are industry references only (7011 lodging, 4511
airlines, 4121 taxis) until the payment channel confirms them.
"""

from __future__ import annotations

import hmac
import hashlib
from urllib.parse import parse_qs, urlparse

from app.config import get_settings

# Reference MCC hints — NOT payment-channel verified.
REF_MCC_LODGING = "7011"
REF_MCC_AIRLINE = "4511"
REF_MCC_TAXI = "4121"

CATEGORY_BY_MCC = {
    REF_MCC_AIRLINE: "Airlines",
    REF_MCC_LODGING: "Hotels",
    REF_MCC_TAXI: "Cabs",
    "5399": "Retail",
}

CATEGORY_LABEL = {
    "hotels": "Hotels",
    "lodges": "Lodges",
    "airlines": "Airlines",
    "cabs": "Cabs",
    "other": "Other",
}


def _m(
    code: str,
    name: str,
    *,
    category: str,
    mcc: str,
    city: str,
    address: str,
    location: str,
    lat: float,
    lng: float,
) -> dict:
    return {
        "code": code,
        "name": name,
        "mcc": mcc,
        "category": category,
        "city": city,
        "address": address,
        "location": location,
        "lat": lat,
        "lng": lng,
        "payment_provider": None,
        "data_source": "demo_seed",
    }


# Demo map / registry candidates. provider_merchant_id is intentionally absent.
OVERALL_MERCHANTS = (
    # —— Hotels (India — major cities / brands) ——
    _m("HTL-TAJ-MGR", "Taj MG Road", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="41/3, Mahatma Gandhi Road, Bengaluru", location="MG Road", lat=12.9738, lng=77.6200),
    _m("HTL-OBEROI-BLR", "The Oberoi Bengaluru", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="37-39, Mahatma Gandhi Road, Bengaluru", location="MG Road", lat=12.9733, lng=77.6185),
    _m("HTL-MARRIOTT-WF", "Bengaluru Marriott Hotel Whitefield", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="Forum Shantiniketan, Whitefield, Bengaluru", location="Whitefield", lat=12.9850, lng=77.7360),
    _m("HTL-SHERATON-WF", "Sheraton Grand Bengaluru Whitefield", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="Prestige Shantiniketan, Whitefield, Bengaluru", location="Whitefield", lat=12.9865, lng=77.7375),
    _m("HTL-DEN-BLR", "The Den Bengaluru", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="2nd Main, Domlur, Bengaluru", location="Domlur", lat=12.9620, lng=77.6385),
    _m("HTL-ITC-GARDENIA", "ITC Gardenia Bengaluru", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="1, Residency Road, Bengaluru", location="Residency Road", lat=12.9710, lng=77.6080),
    _m("HTL-LEELA-PALACE-BLR", "The Leela Palace Bengaluru", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="23, Old Airport Road, Bengaluru", location="Old Airport Road", lat=12.9605, lng=77.6485),
    _m("HTL-RADISSON-BLU-BLR", "Radisson Blu Bengaluru Outer Ring Road", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="Outer Ring Road, Bengaluru", location="ORR", lat=12.9350, lng=77.6950),
    _m("HTL-IBIS-BLR", "ibis Bengaluru City Centre", category="hotels", mcc=REF_MCC_LODGING, city="Bengaluru", address="Lavelle Road, Bengaluru", location="Lavelle Road", lat=12.9718, lng=77.5985),
    _m("HTL-TAJ-PALACE-DEL", "Taj Palace New Delhi", category="hotels", mcc=REF_MCC_LODGING, city="New Delhi", address="Sardar Patel Marg, Diplomatic Enclave, New Delhi", location="Diplomatic Enclave", lat=28.5950, lng=77.1700),
    _m("HTL-OBEROI-DEL", "The Oberoi New Delhi", category="hotels", mcc=REF_MCC_LODGING, city="New Delhi", address="Dr. Zakir Hussain Marg, New Delhi", location="India Gate", lat=28.5965, lng=77.2250),
    _m("HTL-LEELA-PALACE-DEL", "The Leela Palace New Delhi", category="hotels", mcc=REF_MCC_LODGING, city="New Delhi", address="Diplomatic Enclave, Chanakyapuri, New Delhi", location="Chanakyapuri", lat=28.5800, lng=77.1850),
    _m("HTL-ITC-MAURYA", "ITC Maurya New Delhi", category="hotels", mcc=REF_MCC_LODGING, city="New Delhi", address="Diplomatic Enclave, Sardar Patel Marg, New Delhi", location="Chanakyapuri", lat=28.5955, lng=77.1730),
    _m("HTL-HYATT-REGENCY-DEL", "Hyatt Regency Delhi", category="hotels", mcc=REF_MCC_LODGING, city="New Delhi", address="Bhikaiji Cama Place, New Delhi", location="RK Puram", lat=28.5680, lng=77.1880),
    _m("HTL-TAJ-MAHAL-PALACE", "Taj Mahal Palace Mumbai", category="hotels", mcc=REF_MCC_LODGING, city="Mumbai", address="Apollo Bunder, Colaba, Mumbai", location="Colaba", lat=18.9217, lng=72.8330),
    _m("HTL-OBEROI-MUM", "The Oberoi Mumbai", category="hotels", mcc=REF_MCC_LODGING, city="Mumbai", address="Nariman Point, Mumbai", location="Nariman Point", lat=18.9250, lng=72.8210),
    _m("HTL-TRIDENT-NARIMAN", "Trident Nariman Point Mumbai", category="hotels", mcc=REF_MCC_LODGING, city="Mumbai", address="Nariman Point, Mumbai", location="Nariman Point", lat=18.9240, lng=72.8205),
    _m("HTL-ST-REGIS-MUM", "The St. Regis Mumbai", category="hotels", mcc=REF_MCC_LODGING, city="Mumbai", address="Lower Parel, Mumbai", location="Lower Parel", lat=18.9940, lng=72.8250),
    _m("HTL-JW-MARRIOTT-JUHU", "JW Marriott Mumbai Juhu", category="hotels", mcc=REF_MCC_LODGING, city="Mumbai", address="Juhu Tara Road, Mumbai", location="Juhu", lat=19.1020, lng=72.8265),
    _m("HTL-TAJ-BENGAL", "Taj Bengal Kolkata", category="hotels", mcc=REF_MCC_LODGING, city="Kolkata", address="34B, Belvedere Road, Alipore, Kolkata", location="Alipore", lat=22.5320, lng=88.3330),
    _m("HTL-OBEROI-GRAND", "The Oberoi Grand Kolkata", category="hotels", mcc=REF_MCC_LODGING, city="Kolkata", address="15, Jawaharlal Nehru Road, Kolkata", location="Esplanade", lat=22.5600, lng=88.3510),
    _m("HTL-ITC-SONAR", "ITC Sonar Kolkata", category="hotels", mcc=REF_MCC_LODGING, city="Kolkata", address="1, JBS Haldane Avenue, Kolkata", location="EM Bypass", lat=22.5450, lng=88.4000),
    _m("HTL-TAJ-COROMANDEL", "Taj Coromandel Chennai", category="hotels", mcc=REF_MCC_LODGING, city="Chennai", address="37, Mahatma Gandhi Road, Nungambakkam, Chennai", location="Nungambakkam", lat=13.0600, lng=80.2480),
    _m("HTL-ITC-GRAND-CHOLA", "ITC Grand Chola Chennai", category="hotels", mcc=REF_MCC_LODGING, city="Chennai", address="63, Mount Road, Guindy, Chennai", location="Guindy", lat=13.0105, lng=80.2205),
    _m("HTL-LEELA-PALACE-CHN", "The Leela Palace Chennai", category="hotels", mcc=REF_MCC_LODGING, city="Chennai", address="Adyar Seaface, MRC Nagar, Chennai", location="MRC Nagar", lat=13.0170, lng=80.2760),
    _m("HTL-TAJ-KRISHNA", "Taj Krishna Hyderabad", category="hotels", mcc=REF_MCC_LODGING, city="Hyderabad", address="Road No. 1, Banjara Hills, Hyderabad", location="Banjara Hills", lat=17.4150, lng=78.4480),
    _m("HTL-ITC-KOHENOOR", "ITC Kohenur Hyderabad", category="hotels", mcc=REF_MCC_LODGING, city="Hyderabad", address="HITEC City, Hyderabad", location="HITEC City", lat=17.4480, lng=78.3820),
    _m("HTL-PARK-HYATT-HYD", "Park Hyatt Hyderabad", category="hotels", mcc=REF_MCC_LODGING, city="Hyderabad", address="Road No. 2, Banjara Hills, Hyderabad", location="Banjara Hills", lat=17.4230, lng=78.4500),
    _m("HTL-TAJ-LANDS-END", "Taj Lands End Mumbai", category="hotels", mcc=REF_MCC_LODGING, city="Mumbai", address="Bandstand, Bandra West, Mumbai", location="Bandra", lat=19.0440, lng=72.8190),
    _m("HTL-FAIRMONT-JPR", "Fairmont Jaipur", category="hotels", mcc=REF_MCC_LODGING, city="Jaipur", address="2, Riico Kukas, Jaipur", location="Kukas", lat=27.0300, lng=75.9000),
    _m("HTL-RAAS-JODHPUR", "Raas Jodhpur", category="hotels", mcc=REF_MCC_LODGING, city="Jodhpur", address="Tunwar ji ka Burj, Makrana Mohalla, Jodhpur", location="Old City", lat=26.2940, lng=73.0240),
    _m("HTL-UMAID-BHAWAN", "Umaid Bhawan Palace Jodhpur", category="hotels", mcc=REF_MCC_LODGING, city="Jodhpur", address="Circuit House Rd, Jodhpur", location="Umaid Bhawan", lat=26.2810, lng=73.0470),
    _m("HTL-OBERROI-UDAIVILAS", "The Oberoi Udaivilas Udaipur", category="hotels", mcc=REF_MCC_LODGING, city="Udaipur", address="Haridasji Ki Magri, Udaipur", location="Lake Pichola", lat=24.5760, lng=73.6820),
    _m("HTL-TAJ-LAKE-PALACE", "Taj Lake Palace Udaipur", category="hotels", mcc=REF_MCC_LODGING, city="Udaipur", address="Lake Pichola, Udaipur", location="Lake Pichola", lat=24.5755, lng=73.6800),
    _m("HTL-GOA-MARRIOTT", "Goa Marriott Resort & Spa", category="hotels", mcc=REF_MCC_LODGING, city="Panaji", address="Miramar, Panaji, Goa", location="Miramar", lat=15.4820, lng=73.8070),
    _m("HTL-TAJ-EXOTICA-GOA", "Taj Exotica Resort & Spa Goa", category="hotels", mcc=REF_MCC_LODGING, city="Goa", address="Benaulim, South Goa", location="Benaulim", lat=15.2500, lng=73.9200),
    _m("HTL-NOVOTEL-PUN", "Novotel Pune Nagar Road", category="hotels", mcc=REF_MCC_LODGING, city="Pune", address="Weikfield IT City Infopark, Pune", location="Nagar Road", lat=18.5600, lng=73.9300),
    _m("HTL-JW-MARRIOTT-PUN", "JW Marriott Pune", category="hotels", mcc=REF_MCC_LODGING, city="Pune", address="Senapati Bapat Road, Pune", location="S.B. Road", lat=18.5360, lng=73.8290),
    _m("HTL-TAJ-AMRITSAR", "Taj Swarna Amritsar", category="hotels", mcc=REF_MCC_LODGING, city="Amritsar", address="Near Golden Temple, Amritsar", location="Amritsar", lat=31.6200, lng=74.8765),
    _m("HTL-VIVANTA-AHM", "Vivanta Ahmedabad", category="hotels", mcc=REF_MCC_LODGING, city="Ahmedabad", address="SG Highway, Ahmedabad", location="SG Highway", lat=23.0400, lng=72.5100),
    # —— Lodges / guest houses / budget stays ——
    _m("LDG-FABHOTEL-INDIRA", "FabHotel Indiranagar Bengaluru", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Indiranagar, Bengaluru", location="Indiranagar", lat=12.9784, lng=77.6408),
    _m("LDG-OYO-KORAMANGALA", "OYO Townhouse Koramangala", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Koramangala, Bengaluru", location="Koramangala", lat=12.9352, lng=77.6245),
    _m("LDG-TREEBO-TREND", "Treebo Trend Bengaluru", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Jayanagar, Bengaluru", location="Jayanagar", lat=12.9300, lng=77.5800),
    _m("LDG-ZOSTEL-BLR", "Zostel Bengaluru", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Indiranagar, Bengaluru", location="Indiranagar", lat=12.9710, lng=77.6410),
    _m("LDG-YMCA-BLR", "YMCA Guest House Bengaluru", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Nrupathunga Road, Bengaluru", location="Central Bengaluru", lat=12.9760, lng=77.5870),
    _m("LDG-PENTA-MG", "Keys Select Hotel Penta Bengaluru", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Residency Road, Bengaluru", location="Residency Road", lat=12.9705, lng=77.6070),
    _m("LDG-GINGER-BLR", "Ginger Bengaluru Whitefield", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Whitefield, Bengaluru", location="Whitefield", lat=12.9690, lng=77.7490),
    _m("LDG-REDDOORZ-BLR", "RedDoorz Near MG Road Bengaluru", category="lodges", mcc=REF_MCC_LODGING, city="Bengaluru", address="Near MG Road, Bengaluru", location="MG Road", lat=12.9755, lng=77.6065),
    _m("LDG-OYO-CP-DEL", "OYO Townhouse Connaught Place", category="lodges", mcc=REF_MCC_LODGING, city="New Delhi", address="Connaught Place, New Delhi", location="CP", lat=28.6315, lng=77.2167),
    _m("LDG-FABHOTEL-KAROL", "FabHotel Karol Bagh Delhi", category="lodges", mcc=REF_MCC_LODGING, city="New Delhi", address="Karol Bagh, New Delhi", location="Karol Bagh", lat=28.6510, lng=77.1900),
    _m("LDG-ZOSTEL-DEL", "Zostel Delhi", category="lodges", mcc=REF_MCC_LODGING, city="New Delhi", address="Paharganj, New Delhi", location="Paharganj", lat=28.6430, lng=77.2140),
    _m("LDG-YMCA-DEL", "YMCA Tourist Hostel New Delhi", category="lodges", mcc=REF_MCC_LODGING, city="New Delhi", address="Jai Singh Road, New Delhi", location="Connaught Place", lat=28.6280, lng=77.2100),
    _m("LDG-TREEBO-MUM", "Treebo Trend Mumbai Andheri", category="lodges", mcc=REF_MCC_LODGING, city="Mumbai", address="Andheri East, Mumbai", location="Andheri", lat=19.1136, lng=72.8697),
    _m("LDG-OYO-BANDRA", "OYO Flagship Bandra West", category="lodges", mcc=REF_MCC_LODGING, city="Mumbai", address="Bandra West, Mumbai", location="Bandra", lat=19.0596, lng=72.8295),
    _m("LDG-ZOSTEL-MUM", "Zostel Mumbai", category="lodges", mcc=REF_MCC_LODGING, city="Mumbai", address="Colaba, Mumbai", location="Colaba", lat=18.9067, lng=72.8147),
    _m("LDG-GINGER-MUM", "Ginger Mumbai Andheri", category="lodges", mcc=REF_MCC_LODGING, city="Mumbai", address="MIDC, Andheri East, Mumbai", location="Andheri East", lat=19.1170, lng=72.8700),
    _m("LDG-FABHOTEL-CHN", "FabHotel T Nagar Chennai", category="lodges", mcc=REF_MCC_LODGING, city="Chennai", address="T Nagar, Chennai", location="T Nagar", lat=13.0418, lng=80.2341),
    _m("LDG-OYO-HYD", "OYO Townhouse HITEC City", category="lodges", mcc=REF_MCC_LODGING, city="Hyderabad", address="HITEC City, Hyderabad", location="HITEC City", lat=17.4474, lng=78.3762),
    _m("LDG-ZOSTEL-GOA", "Zostel Goa Anjuna", category="lodges", mcc=REF_MCC_LODGING, city="Goa", address="Anjuna, North Goa", location="Anjuna", lat=15.5730, lng=73.7400),
    _m("LDG-BACKPACKER-PUNE", "Backpacker Panda Pune", category="lodges", mcc=REF_MCC_LODGING, city="Pune", address="Koregaon Park, Pune", location="Koregaon Park", lat=18.5362, lng=73.8930),
    _m("LDG-TREEBO-JPR", "Treebo Trend Jaipur MI Road", category="lodges", mcc=REF_MCC_LODGING, city="Jaipur", address="MI Road, Jaipur", location="MI Road", lat=26.9150, lng=75.8200),
    _m("LDG-OYO-KOL", "OYO Townhouse Park Street Kolkata", category="lodges", mcc=REF_MCC_LODGING, city="Kolkata", address="Park Street, Kolkata", location="Park Street", lat=22.5530, lng=88.3520),
    _m("LDG-GINGER-CHN", "Ginger Chennai Vadapalani", category="lodges", mcc=REF_MCC_LODGING, city="Chennai", address="Vadapalani, Chennai", location="Vadapalani", lat=13.0500, lng=80.2120),
    _m("LDG-FABHOTEL-PUNE", "FabHotel Hinjewadi Pune", category="lodges", mcc=REF_MCC_LODGING, city="Pune", address="Hinjewadi, Pune", location="Hinjewadi", lat=18.5910, lng=73.7380),
    # —— Airlines ——
    _m("AIR-INDIA", "Air India", category="airlines", mcc=REF_MCC_AIRLINE, city="Bengaluru", address="Kempegowda International Airport, Bengaluru", location="Kempegowda Airport", lat=13.1989, lng=77.7068),
    _m("AIR-INDIGO", "IndiGo", category="airlines", mcc=REF_MCC_AIRLINE, city="Bengaluru", address="Kempegowda International Airport, Bengaluru", location="Kempegowda Airport", lat=13.1995, lng=77.7075),
    _m("AIR-SPICEJET", "SpiceJet", category="airlines", mcc=REF_MCC_AIRLINE, city="New Delhi", address="Indira Gandhi International Airport, New Delhi", location="IGI Airport", lat=28.5562, lng=77.1000),
    _m("AIR-VISTARA", "Vistara", category="airlines", mcc=REF_MCC_AIRLINE, city="Mumbai", address="Chhatrapati Shivaji Maharaj International Airport, Mumbai", location="CSMIA", lat=19.0896, lng=72.8656),
    _m("AIR-AKASA", "Akasa Air", category="airlines", mcc=REF_MCC_AIRLINE, city="Mumbai", address="Chhatrapati Shivaji Maharaj International Airport, Mumbai", location="CSMIA", lat=19.0900, lng=72.8660),
    _m("AIR-ALLIANCE", "Alliance Air", category="airlines", mcc=REF_MCC_AIRLINE, city="New Delhi", address="Indira Gandhi International Airport, New Delhi", location="IGI Airport", lat=28.5565, lng=77.1005),
    _m("AIR-AIRINDIA-EXPRESS", "Air India Express", category="airlines", mcc=REF_MCC_AIRLINE, city="Kochi", address="Cochin International Airport, Kochi", location="CIAL", lat=10.1520, lng=76.4019),
    # —— Cabs / ride-hail ——
    _m("CAB-OLA", "Ola", category="cabs", mcc=REF_MCC_TAXI, city="Bengaluru", address="Bengaluru metro area", location="Bengaluru", lat=12.9716, lng=77.5946),
    _m("CAB-UBER", "Uber", category="cabs", mcc=REF_MCC_TAXI, city="Bengaluru", address="Bengaluru metro area", location="Bengaluru", lat=12.9750, lng=77.6000),
    _m("CAB-BCS", "Bangalore Cab Services", category="cabs", mcc=REF_MCC_TAXI, city="Bengaluru", address="Bengaluru", location="Bengaluru", lat=12.9352, lng=77.6245),
    _m("CAB-MITRA", "Cab Mitra Bangalore", category="cabs", mcc=REF_MCC_TAXI, city="Bengaluru", address="Bengaluru", location="Bengaluru", lat=12.9279, lng=77.6271),
    _m("CAB-HEBBAR", "Hebbar's Cabs Bangalore", category="cabs", mcc=REF_MCC_TAXI, city="Bengaluru", address="Bengaluru", location="Hebbal / Bengaluru", lat=13.0358, lng=77.5970),
    _m("CAB-RAPIDO", "Rapido", category="cabs", mcc=REF_MCC_TAXI, city="Bengaluru", address="Bengaluru metro area", location="Bengaluru", lat=12.9780, lng=77.5900),
    _m("CAB-MERU", "Meru Cabs", category="cabs", mcc=REF_MCC_TAXI, city="Mumbai", address="Mumbai metro area", location="Mumbai", lat=19.0760, lng=72.8777),
    _m("CAB-BLUSMART", "BluSmart", category="cabs", mcc=REF_MCC_TAXI, city="New Delhi", address="NCR metro area", location="Delhi NCR", lat=28.6139, lng=77.2090),
    _m("CAB-NCR", "Delhi NCR Cab Services", category="cabs", mcc=REF_MCC_TAXI, city="New Delhi", address="Delhi NCR", location="Delhi NCR", lat=28.5355, lng=77.3910),
    _m("CAB-MUMBAI-LOCAL", "Mumbai Local Cabs", category="cabs", mcc=REF_MCC_TAXI, city="Mumbai", address="Mumbai", location="Mumbai", lat=19.0170, lng=72.8470),
    _m("CAB-HYD-CITY", "Hyderabad City Cabs", category="cabs", mcc=REF_MCC_TAXI, city="Hyderabad", address="Hyderabad", location="Hyderabad", lat=17.3850, lng=78.4867),
    _m("CAB-CHENNAI-CALL", "Chennai Call Taxi", category="cabs", mcc=REF_MCC_TAXI, city="Chennai", address="Chennai", location="Chennai", lat=13.0827, lng=80.2707),
    _m("CAB-GOA-TOURS", "Goa Airport Taxi", category="cabs", mcc=REF_MCC_TAXI, city="Goa", address="Dabolim / Mopa airports", location="Goa", lat=15.3800, lng=73.8300),
    _m("CAB-JAIPUR-TOURS", "Jaipur Tourist Cabs", category="cabs", mcc=REF_MCC_TAXI, city="Jaipur", address="Jaipur", location="Jaipur", lat=26.9124, lng=75.7873),
    # Legacy demo retail (blocked for travel) — kept for gateway purpose tests
    _m("OTHER-01", "Unapproved Retail Demo", category="other", mcc="5399", city="Bengaluru", address="Indiranagar, Bengaluru", location="Indiranagar", lat=12.9784, lng=77.6408),
)

# Merchants bootstrap-approved for the demo travel allocation (company-side only).
DEMO_TRAVEL_CODES = (
    "HTL-TAJ-MGR",
    "HTL-OBEROI-BLR",
    "AIR-INDIA",
    "AIR-INDIGO",
    "CAB-OLA",
    "CAB-UBER",
)


def catalog_entry(code: str) -> dict | None:
    return next((item for item in OVERALL_MERCHANTS if item["code"] == code), None)


def merchant_location(code: str) -> str:
    entry = catalog_entry(code)
    return str(entry["location"]) if entry and entry.get("location") else "Other"


def merchant_category(mcc: str, code: str | None = None) -> str:
    entry = catalog_entry(code) if code else None
    if entry and entry.get("category"):
        return CATEGORY_LABEL.get(str(entry["category"]), str(entry["category"]).title())
    if mcc == REF_MCC_LODGING:
        return "Hotels"
    return CATEGORY_BY_MCC.get(mcc, "Other")


def merchant_coords(code: str) -> tuple[float, float] | None:
    entry = catalog_entry(code)
    if entry is None or entry.get("lat") is None or entry.get("lng") is None:
        return None
    return float(entry["lat"]), float(entry["lng"])


def qr_payload(code: str) -> str:
    return f"erupee://pay?merchant={code}&sig={_sign(code)}"


def code_from_scan(raw: str) -> str:
    """Return the merchant code from a typed code or a signed QR payload."""
    text = raw.strip()
    if not text.lower().startswith("erupee:"):
        if not text or len(text) > 80:
            raise ValueError("not a merchant code")
        return text
    parsed = urlparse(text)
    if parsed.scheme.lower() != "erupee" or parsed.netloc.lower() != "pay":
        raise ValueError("not a merchant qr")
    query = parse_qs(parsed.query)
    code = (query.get("merchant") or [""])[0].strip()
    signature = (query.get("sig") or [""])[0].strip()
    expected = _sign(code)
    if not code or len(signature) != len(expected) or not hmac.compare_digest(signature, expected):
        raise ValueError("bad merchant qr")
    return code


def _sign(code: str) -> str:
    secret = get_settings().jwt_secret.encode()
    digest = hmac.new(secret, f"erupee-merchant:{code}".encode(), hashlib.sha256).hexdigest()
    return digest[:32]
