## 2027-01-02: The price estimator counts the exact quantity, sofa and bench lengths, and production prices (branch `feat/pricing-exact-quantity`, no SQL)

- The number of pieces counts exactly, instead of 1-10, 11-50 and 51+. 50 pieces are never priced below half the price of one.
- A sofa or bench written with its length only is no longer "size not read": the usual depth completes it.
- A production price in Remarks, next to a sampling price, is learned for the pieces it starts at: chairs 50, big armchairs 10, every other product 5.
- Tested on live prices with each client hidden in turn: typical miss 25.1% to 23.7%. Who sees suggestions is unchanged.
