<?php

namespace Database\Seeders;

use App\Models\City;
use Illuminate\Database\Seeder;

/** Pilot city: Kabankalan City, Negros Occidental. Edit contacts in Admin → City settings before go-live. */
class CitySeeder extends Seeder
{
    public function run()
    {
        $city = City::updateOrCreate(['slug' => 'kabankalan'], [
            'name' => 'Kabankalan City',
            'province' => 'Negros Occidental',
            'code' => 'KAB',
            'app_name' => 'LazeePH',
            'office_name' => 'City Tricycle Regulatory and Management Office',
            'office_short_name' => 'CTRAMO',
            'office_phone' => null,   // to be provided by the city office
            'office_email' => null,
            'office_address' => 'Kabankalan City Hall, Kabankalan City, Negros Occidental',
            'primary_color' => '#C24B06',
            'map_center_lat' => 9.9886,
            'map_center_lng' => 122.8148,
            'map_zoom' => 14,
            'emergency_contacts' => [
                ['label' => 'National Emergency Hotline', 'number' => '911'],
            ],
            'driver_requirements' => [
                "Professional driver's license",
                'Tricycle franchise / Motorized Tricycle Operator Permit (MTOP)',
                'LTO Certificate of Registration and Official Receipt',
                'Barangay clearance',
                'Police or NBI clearance',
                'Recent 2x2 photo',
            ],
            'settings' => [],
        ]);

        $barangays = ['Bantayan', 'Binicuil', 'Camansi', 'Camingawan', 'Camugao', 'Carol-an', 'Daan Banua', 'Hilamonan',
            'Inapoy', 'Linao', 'Locotan', 'Magballo', 'Oringao', 'Orong', 'Pinaguinpinan', 'Salong', 'Tabugon', 'Tagoc',
            'Tagukon', 'Talubangi', 'Tampalon', 'Tan-Awan', 'Tapi',
            'Barangay 1 (Poblacion)', 'Barangay 2 (Poblacion)', 'Barangay 3 (Poblacion)', 'Barangay 4 (Poblacion)',
            'Barangay 5 (Poblacion)', 'Barangay 6 (Poblacion)', 'Barangay 7 (Poblacion)', 'Barangay 8 (Poblacion)',
            'Barangay 9 (Poblacion)'];
        foreach ($barangays as $b) {
            $city->barangays()->firstOrCreate(['name' => $b]);
        }
    }
}
