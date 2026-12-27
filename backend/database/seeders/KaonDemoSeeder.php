<?php

namespace Database\Seeders;

use App\Models\Ad;
use App\Models\City;
use App\Models\Merchant;
use App\Models\User;
use Illuminate\Database\Seeder;

/**
 * DEMO stores, menus and ads for Kaon. All businesses here are fictional.
 * Store owners sign in to the Store app with 0920000000N; the Business admin is business@demo.local.
 * Safe to run again (php artisan db:seed --class=KaonDemoSeeder).
 */
class KaonDemoSeeder extends Seeder
{
    public function run()
    {
        if (! app()->environment(['local', 'testing'])) return; // demo data with known passwords: never on a server
        $city = City::where('slug', 'kabankalan')->firstOrFail();
        [$lat, $lng] = [$city->map_center_lat, $city->map_center_lng];

        User::firstOrCreate(['email' => 'business@demo.local'], ['name' => 'Demo Business Admin', 'role' => 'commerce_admin',
            'city_id' => $city->id, 'password' => bcrypt(DemoSeeder::PASSWORD)]);

        $stores = [
            ['Kan-anan ni Inday', 'Filipino', 'Home-cooked ulam, rice all day', '#B45309', 15, [0.0012, -0.0018], 4.7, 212, [
                'Ulam' => [['Chicken adobo', 'Slow-cooked in soy, vinegar and garlic', 75, true], ['Pork sinigang', 'Sour tamarind broth with kangkong and radish', 90, true],
                    ['Laing', 'Taro leaves in coconut milk, a little spicy', 60, false], ['Pinakbet', 'Squash, okra, eggplant and bagoong', 60, false],
                    ['Fried bangus', 'Boneless milkfish, crisp skin', 85, false]],
                'Rice & sides' => [['Plain rice', null, 15, false], ['Garlic rice', null, 20, false], ['Ensaladang mangga', 'Green mango, tomato, onion', 35, false]],
                'Drinks' => [['Iced tea', '16 oz', 25, false], ['Buko juice', 'Fresh young coconut', 40, false]],
            ]],
            ['Inasal sa Plaza', 'Grill', 'Charcoal-grilled, basted with achuete oil', '#C2410C', 20, [-0.0009, 0.0021], 4.8, 356, [
                'Inasal' => [['Paa (leg quarter)', 'With unlimited-style rice cup and chicken oil', 120, true], ['Pecho (breast)', 'Bigger cut, same marinade', 130, true],
                    ['Pork BBQ, 3 sticks', 'Sweet soy glaze', 75, false], ['Isol (chicken tail), 3 sticks', null, 60, false]],
                'Extras' => [['Extra rice', null, 15, false], ['Atchara', 'Pickled papaya', 15, false], ['Chicken oil', null, 10, false]],
                'Drinks' => [['Calamansi juice', null, 30, false], ['Softdrinks in can', null, 40, false]],
            ]],
            ['Tita Mely\'s Bakeshop', 'Bakery', 'Pan de sal out of the oven from 5 AM', '#A16207', 10, [0.0021, 0.0008], 4.6, 148, [
                'Bread' => [['Pan de sal, 10 pcs', null, 40, true], ['Ensaymada', 'Butter, sugar and cheese', 35, true], ['Spanish bread, 5 pcs', null, 45, false],
                    ['Pan de coco, 5 pcs', null, 45, false]],
                'Cakes & kakanin' => [['Ube roll slice', null, 55, false], ['Bibingka', 'With salted egg', 50, false], ['Puto, 6 pcs', null, 40, false]],
                'Coffee' => [['Kapeng barako', 'Hot, 12 oz', 35, false]],
            ]],
            ['Kape Kabankalan', 'Coffee', 'Local beans, cold brew and snacks', '#3F3F46', 10, [-0.0016, -0.0011], 4.5, 97, [
                'Coffee' => [['Iced Spanish latte', '16 oz', 95, true], ['Americano', '12 oz hot', 70, false], ['Cold brew', '16 oz', 90, false]],
                'Non-coffee' => [['Iced chocolate', null, 85, false], ['Calamansi soda', null, 70, false]],
                'Snacks' => [['Clubhouse sandwich', null, 120, true], ['Fries', 'Sea salt or cheese', 65, false]],
            ]],
            ['Lomi Haus', 'Noodles', 'Thick egg noodles, rich broth', '#0F766E', 15, [0.0031, -0.0024], 4.4, 120, [
                'Noodles' => [['Special lomi', 'Pork, liver, kikiam, quail egg', 95, true], ['Pancit canton', 'Good for 2', 120, false], ['Batchoy', 'La Paz-style', 85, true]],
                'Siopao & more' => [['Siopao asado', null, 40, false], ['Lumpia shanghai, 10 pcs', null, 80, false]],
                'Drinks' => [['Iced tea', '16 oz', 25, false]],
            ]],
            ['Halo-Halo Corner', 'Desserts', 'Shaved ice, leche flan, ube', '#7C3AED', 10, [-0.0026, 0.0004], 4.6, 88, [
                'Halo-halo' => [['Halo-halo special', 'Leche flan, ube, pinipig', 85, true], ['Mais con yelo', null, 55, false]],
                'Others' => [['Turon, 3 pcs', 'Banana and langka', 45, false], ['Buko pandan', null, 50, false]],
            ]],
            // Grocery and pharmacy (store_type). Items may carry a unit and, at a pharmacy, "prescription needed".
            ['Sari-Sari ni Nanay Ising', 'Sari-sari store', 'Rice, canned goods and household needs', '#15803D', 10, [0.0008, 0.0030], 4.5, 64, [
                'Rice & staples' => [['Well-milled rice', 'Local, per kilo', 52, true, 'kg'], ['Brown sugar', null, 70, false, 'kg'], ['Eggs, medium', null, 95, true, 'dozen']],
                'Canned & instant' => [['Sardines in tomato sauce', '155 g', 24, false, 'can'], ['Corned beef', '150 g', 45, false, 'can'], ['Instant pancit canton', null, 16, false, 'pack']],
                'Household' => [['Laundry powder', '70 g sachet', 9, false, 'sachet'], ['Dishwashing liquid', '250 ml', 38, false, 'bottle']],
            ], 'grocery'],
            ['Botika sa Poblacion', 'Drugstore', 'Generic and branded medicines', '#1D4ED8', 10, [-0.0019, 0.0027], 4.7, 81, [
                'Over the counter' => [['Paracetamol 500 mg', 'For fever and pain', 2.5, true, 'tablet'], ['Oral rehydration salts', null, 12, false, 'sachet'], ['Vitamin C 500 mg', null, 4, false, 'tablet']],
                'Prescription (Rx)' => [['Amoxicillin 500 mg', 'Antibiotic. Prescription needed.', 9, false, 'capsule', true], ['Losartan 50 mg', 'For blood pressure. Prescription needed.', 7, false, 'tablet', true]],
                'First aid' => [['Adhesive bandages', '10 strips', 35, false, 'box'], ['Isopropyl alcohol 70%', '250 ml', 55, false, 'bottle']],
            ], 'pharmacy'],
        ];

        $merchants = [];
        foreach ($stores as $i => $s) {
            [$name, $cat, $tag, $color, $prep, $off, $rating, $count, $menu] = $s;
            $type = $s[9] ?? 'food';
            $owner = User::firstOrCreate(['phone' => sprintf('0920000%04d', $i + 1)], ['name' => "Owner of {$name}", 'role' => 'merchant', 'city_id' => $city->id]);
            $m = Merchant::firstOrCreate(['owner_id' => $owner->id], [
                'city_id' => $city->id, 'name' => $name, 'slug' => \Illuminate\Support\Str::slug($name).'-demo', 'category' => $cat, 'tagline' => $tag,
                'address' => 'DEMO address, Poblacion, Kabankalan City', 'lat' => $lat + $off[0], 'lng' => $lng + $off[1], 'phone' => $owner->phone,
                'brand_color' => $color, 'prep_minutes' => $prep, 'min_order' => $i === 1 ? 100 : 0, 'is_open' => $i !== 5,
                'rating_avg' => $rating, 'rating_count' => $count, 'orders_count' => $count * 3, 'store_type' => $type,
            ]);
            if ($m->store_type !== $type) $m->update(['store_type' => $type]);
            // Sample stall photo (Unsplash, free licence) so the demo shows real covers; owners replace it in the store app.
            $sample = database_path('seeders/media/covers/store-'.($i + 1).'.jpg');
            if (! $m->cover_path && is_file($sample)) {
                $path = 'media/'.\Illuminate\Support\Str::random(32).'.jpg';
                \App\Support\Media::disk()->put($path, file_get_contents($sample));
                $m->update(['cover_path' => $path]);
            }
            $merchants[$cat] = $m;
            if ($m->items()->exists()) continue;
            $sort = 0;
            foreach ($menu as $section => $items) {
                $c = $m->categories()->create(['name' => $section, 'sort' => $sort++]);
                foreach ($items as $k => $it) {
                    [$item, $desc, $price, $popular] = $it;
                    $m->items()->create(['menu_category_id' => $c->id, 'name' => $item, 'description' => $desc, 'price' => $price, 'is_popular' => $popular, 'sort' => $k,
                        'unit' => $it[4] ?? null, 'requires_rx' => $it[5] ?? false]);
                }
            }
        }

        if (! Ad::where('city_id', $city->id)->exists()) {
            $ads = [
                ['LazeePH', 'all', 'Your business here', 'Reach riders and food lovers across Kabankalan every day.', 'Advertise with us', null, '#111418', 10, 0, false],
                ['Tita Mely\'s Bakeshop', 'all', 'Pan de sal, hot at 5 AM', 'Delivered to your door before the first jeep leaves.', 'Order now', '/ride/food/m/'.$merchants['Bakery']->id, '#A16207', 6, 1500, true],
                ['Kape Kabankalan', 'home', 'Buy 1, take 1 iced latte', 'Every Tuesday, 2–5 PM. Show this in-store or order in Kaon.', 'See menu', '/ride/food/m/'.$merchants['Coffee']->id, '#3F3F46', 5, 1000, false],
                ['Inasal sa Plaza', 'food', 'Free extra rice with any paa', 'This week only, on orders through Kaon.', 'Order inasal', '/ride/food/m/'.$merchants['Grill']->id, '#C2410C', 5, 1200, true],
            ];
            foreach ($ads as [$adv, $place, $head, $body, $cta, $link, $bg, $w, $amt, $paid]) {
                Ad::create(['city_id' => $city->id, 'advertiser' => $adv, 'placement' => $place, 'headline' => $head, 'body' => $body, 'cta_label' => $cta,
                    'link_url' => $link, 'bg_color' => $bg, 'weight' => $w, 'contract_amount' => $amt, 'paid' => $paid,
                    'starts_on' => today()->subDays(3), 'ends_on' => today()->addDays(27)]);
            }
        }
        // Demo promos, paid for by the stores themselves: a code at the bakery and a referral reward at the inasal place.
        if (! \App\Models\Promo::where('city_id', $city->id)->exists()) {
            \App\Models\Promo::create(['city_id' => $city->id, 'kind' => 'code', 'merchant_id' => $merchants['Bakery']->id, 'code' => 'PANDESAL10',
                'title' => 'Morning treat', 'discount_type' => 'percent', 'value' => 10, 'max_discount' => 50, 'min_order' => 100, 'per_user' => 3,
                'ends_at' => now()->addDays(30), 'active' => true, 'created_by' => $merchants['Bakery']->owner_id]);
            \App\Models\Promo::create(['city_id' => $city->id, 'kind' => 'referral', 'merchant_id' => $merchants['Grill']->id,
                'title' => 'Bring a friend', 'discount_type' => 'fixed', 'value' => 30, 'reward_value' => 30, 'min_order' => 150, 'per_user' => 1,
                'new_customers_only' => true, 'active' => true, 'created_by' => $merchants['Grill']->owner_id]);
        }
        // Inbox demo: an upcoming deal (starts in 3 days) and a few notices from the city and the business office.
        if (! \App\Models\Promo::where('code', 'HALO20')->exists() && isset($merchants['Desserts'])) {
            \App\Models\Promo::create(['city_id' => $city->id, 'kind' => 'code', 'merchant_id' => $merchants['Desserts']->id, 'code' => 'HALO20',
                'title' => 'Halo-halo weekend', 'discount_type' => 'percent', 'value' => 20, 'max_discount' => 60, 'min_order' => 120, 'per_user' => 2,
                'starts_at' => now()->addDays(3)->startOfDay(), 'ends_at' => now()->addDays(5)->endOfDay(), 'active' => true, 'created_by' => $merchants['Desserts']->owner_id]);
        }
        if (! \App\Models\Announcement::where('city_id', $city->id)->exists()) {
            foreach ([
                ['system', 'LazeePH is live in Kabankalan', 'Rides, food, Pabakal and Padala in one app. Every driver is accredited by CTRAMO and every rider is approved by their group.', null, 2],
                ['safety', 'Rainy days: ride safe', 'Wait for your driver under a roof and check the plate number in the app before you get on. Press SOS any time you feel unsafe.', '/ride/book', 1],
                ['deal', 'Payday treats this week', 'Stores on Kaon have codes running until Sunday. Open Deals to see them all.', '/ride/food', 0],
            ] as [$kind, $title, $body, $link, $daysAgo]) {
                \App\Models\Announcement::create(['city_id' => $city->id, 'kind' => $kind, 'title' => $title, 'body' => $body, 'link_url' => $link,
                    'starts_at' => now()->subDays($daysAgo), 'ends_at' => now()->addDays(30)]);
            }
        }
        \App\Http\Controllers\Api\InboxController::forgetCity($city->id);
        $this->command?->info('Kaon demo: 6 food stores, 1 grocery, 1 pharmacy (owners 09200000001–8), promo PANDESAL10, Business admin business@demo.local / '.DemoSeeder::PASSWORD);
    }
}
