// 1,024 short everyday words for a suggested password. Keep that number: each
// word is then worth exactly 10 bits. No two sound the same, and none is a word
// for a person, because chance can put an unkind one next to it.
export const WORDS = `
able acorn after age air alarm album alley almond alone amber anchor angle ankle antler apple apron arch arena
arm army arrow atlas attic autumn award back bacon badge badger bag bagel balcony ball balloon bamboo banana
band bank barley barn basin basket bath bay beach beak bean bear beard beaver bed bee beetle bell belt bench
berry best bike bird bite black blade blanket blazer blender blink blossom blue board boat body bone bonnet
book boot border boss bottle bottom bowl box bracelet brain branch brass brave bread brick bridge broccoli
broom brown brush bubble bucket buckle budget buffalo bug bulb bull bump bunny burger bus bush butter button
cabbage cabin cable cactus cafe cage cake calf calm camel camera camp canal candle candy canoe canvas canyon
cap car card cargo carpet carrot cart castle cat catch cave cedar ceiling celery cello chain chair chalk charm
chart cheek cheese cherry chess chest chicken chimney chin choir church cider cinema circle circus city clap
class clay clean clever cliff climb clock closet cloth cloud clover club coast coat cocoa coconut coffee coin
cold collar comb comet comic compass cookie copper coral corn corner cotton couch cough count cover cow crab
crane crayon cream creek cricket crop cross crown cruise crumb crust cup curl curry curtain curve cushion
cycle daisy dance dark dawn day deck deep deer denim desert desk diary dice diet dinner dirt dish ditch dock
dog dolphin domino donkey door dot dough dove dozen draw dream dress drift drill drink drive drop drum dry
duck dune dust duty eagle ear early earth east easy echo edge eel egg eggplant eight elbow elm emerald empty
engine enjoy evening exit eye fabric face fair faith falcon fall fan farm fast faucet feast feather fence fern
ferry festival fiddle field fig film finch finger fire fish fist five flag flame flannel flash flat fleece
fleet flight flock floor flour flute fly foam fog folder food foot forest fork fort forty fossil fountain fox
frame free freezer fresh frog frost fruit fuel full funny fur future galaxy gallery game garage garden garlic
gate gentle gift ginger giraffe glad glass globe glove glue goal goat goggles gold golf good goose grain grape
grass gravel gravy green grill grin ground group grow guitar habit hair half hall hammer hammock hamster hand
handle happy harp harvest hat hawk hay hazel hazelnut head heart heat heavy hedge heel helmet hen herb high
hill hip hobby hockey holiday hollow honey hood hook hope horn horse hotel hour house hug hundred hunt hut ice
iceberg idea igloo inch ink insect iron island ivory ivy jacket jaguar jam jar jaw jazz jeans jelly jet jewel
job joke jolly journey juice jump jungle kangaroo kayak keen kettle key kick kind kiss kitchen kite kitten
knee knife knot koala label lace ladder lake lamb lamp land lane lantern laptop large laser late laugh laundry
lava lavender lawn lazy leaf leap leather left leg lemon lemonade lens leopard letter lettuce level library
light lily lime line lion lip list little lizard lobby lobster local lock log long loop lotus loud love low
lucky lunch machine magic magnet mail mango map maple marble march margin market marsh mask mast match maze
meadow meal melody melon menu metal meteor middle midnight milk mill mind minute mirror mist mitten mixer moon
morning mosaic moss moth motor mountain mouse mouth movie mud muffin mule museum mushroom music mustard nail
name napkin narrow navy neck needle nest net new nice night nine noise noodle noon north nose note novel
number nut nutmeg oak oasis oat oatmeal ocean octopus office oil old olive omelet onion open opera orange
orbit orchard orchid organ ostrich otter oven owl oyster paddle page paint palace palm pan panda panel papaya
paper parade parcel park parrot parsley party pasta pastry patch path patio paw peach peacock peanut pear
pearl pebble pelican pen pencil penguin pepper perfume photo piano pickle picnic picture pig pigeon pillow
pine pink pipe pizza place plain planet plant planter plate play plaza plum pocket poem point polar pole
polite pond pony pool popcorn porch port post potato pottery powder pretzel print prize proud public pudding
pump pumpkin puppet puppy purple purse puzzle quick quiet quilt quiz rabbit raccoon race radar radio radish
raft rail rain ranch raven razor ready recipe record red reef rest rhyme ribbon rice rich ride right ring
river road roast robin robot rock rocket roof room root rope rose round royal ruby rug ruler sack saddle
safari sail salad salmon salt sand sandal sauce sausage scarf scene school science scooter score sea seal
season seat seaweed seed sesame seven shade shadow shark sharp sheep shelf shell shield shiny ship shirt shoe
shop shore short shovel shower shrimp sign silent silk silver simple sink six skate ski skillet skirt sky sled
sleep sleeve slice slide slipper slow small smart smile smoke snack snail snake snorkel snow soap soccer sock
sofa soft soil song soup south space spark sparrow speaker spice spider spinach spiral spoon sport spot spring
square squash squid squirrel stable stadium stage stair stamp stapler star station statue steam steel stem
step stick stone stool store storm story stove straw stream street string strong studio sugar suit suitcase
summer sun sunset supper surf swan sweater sweet swim swing sword syrup table tadpole tail tall tango tape
taxi tea teapot temple ten tennis tent test thimble thirty thread three throat throne thumb thunder ticket
tide tiger tile timber time tiny toast toaster today toffee tomato tongue tool tooth top torch tortoise towel
tower town toy track tractor trail train tray treasure tree triangle tribe trip tripod trophy truck trumpet
trunk tugboat tulip tuna tunnel turkey turnip turtle twelve twenty twig twin twist under uniform unit upper
valley value van vanilla vase velvet village vine vinegar violet violin visit voice volcano waffle wagon walk
wall walnut warm wash watch water wave wax weather week west whale wheat wheel whisk whisper whistle white
wide wild willow wind window wing winter wire wish wolf wonder wood wool word work world wrist yard yarn year
yellow young zebra zero zipper zone zoo zucchini`.trim().split(/\s+/)
