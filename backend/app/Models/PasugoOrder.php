<?php

namespace App\Models;

/**
 * Pabakal (a rider buys for you) and Padala (a parcel) orders: the Pasugo service, in its own database.
 * Same columns and rules as a food order (FoodOrder), so the rider app and the order screens treat both alike.
 * Numbers start at 1,000,000,000 so a Pasugo order and a food order never share an id
 * (billing, chat and notices refer to an order by its id alone).
 */
class PasugoOrder extends FoodOrder
{
    protected const DOMAIN = 'pasugo';
    public const ID_START = 1000000000;
    public const TYPES = ['pabakal', 'padala'];

    protected $table = 'pasugo_orders';
}
