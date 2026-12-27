import type { EQUIPMENT } from '../shared/profile'
import type { BodyArea, CustomExercise, KINDS, Muscle } from '../shared/training'

type Equipment = (typeof EQUIPMENT)[number]
export type Exercise = {
  id: string
  name: string
  /** Exercises in the same slot can replace each other. */
  slot: string
  muscle: Muscle
  also: Muscle[]
  needs: Equipment | null
  /** bodyweight = weight can be added; reps = progress only by doing more reps. Dumbbell weights are per hand. */
  kind: (typeof KINDS)[number]
  repMin: number
  repMax: number
  /** Joints it loads heavily. */
  loads: BodyArea[]
  aliases: string[]
}

type Row = [name: string, needs: Equipment | null, kind: Exercise['kind'], reps: [number, number], loads: BodyArea[], aliases?: string[]]
const slot = (name: string, muscle: Muscle, also: Muscle[], rows: Row[]): Exercise[] =>
  rows.map(([title, needs, kind, [repMin, repMax], loads, aliases = []]) => ({
    id: title.toLowerCase().replace(/[^a-z]+/g, '-'), name: title, slot: name, muscle, also, needs, kind, repMin, repMax, loads, aliases
  }))

/** Order matters: earlier ones are preferred as main lifts. Never rename an exercise: its id is stored in the log. */
export const LIBRARY: Exercise[] = [
  ...slot('press', 'Chest', ['Triceps', 'Shoulders'], [
    ['Bench press', 'Barbell', 'barbell', [6, 10], ['Shoulder', 'Wrist'], ['bench', 'flat bench', 'bb bench', 'barbell bench press']],
    ['Dumbbell bench press', 'Dumbbells', 'dumbbell', [8, 12], ['Shoulder'], ['db bench', 'db press', 'flat db press', 'dumbbell press']],
    ['Machine chest press', 'Machines', 'machine', [8, 12], [], ['chest press']],
    ['Smith bench press', 'Smith machine', 'barbell', [8, 12], ['Shoulder'], ['smith bench']],
    ['Push-up', null, 'reps', [10, 25], ['Wrist'], ['pushup', 'press up']]
  ]),
  ...slot('incline', 'Chest', ['Shoulders', 'Triceps'], [
    ['Incline bench press', 'Barbell', 'barbell', [6, 10], ['Shoulder', 'Wrist'], ['incline bench', 'incline barbell press']],
    ['Incline dumbbell press', 'Dumbbells', 'dumbbell', [8, 12], ['Shoulder'], ['incline db', 'incline db press', 'incline db bench']],
    ['Incline machine press', 'Machines', 'machine', [8, 12], [], ['incline chest press']],
    ['Smith incline press', 'Smith machine', 'barbell', [8, 12], ['Shoulder'], ['smith incline']]
  ]),
  ...slot('fly', 'Chest', [], [
    ['Cable fly', 'Cables', 'cable', [10, 15], [], ['cable crossover', 'cable flye', 'crossover']],
    ['Pec deck', 'Machines', 'machine', [10, 15], [], ['machine fly', 'chest fly', 'butterfly']],
    ['Dumbbell fly', 'Dumbbells', 'dumbbell', [10, 15], ['Shoulder'], ['db fly', 'flye']]
  ]),
  ...slot('shoulder press', 'Shoulders', ['Triceps'], [
    ['Overhead press', 'Barbell', 'barbell', [6, 10], ['Shoulder', 'Lower back'], ['ohp', 'military press', 'barbell shoulder press', 'standing press']],
    ['Dumbbell shoulder press', 'Dumbbells', 'dumbbell', [8, 12], ['Shoulder'], ['db shoulder press', 'shoulder press', 'seated db press', 'arnold press']],
    ['Machine shoulder press', 'Machines', 'machine', [8, 12], [], []],
    ['Pike push-up', null, 'reps', [8, 20], ['Shoulder', 'Wrist'], []]
  ]),
  ...slot('side raise', 'Shoulders', [], [
    ['Dumbbell lateral raise', 'Dumbbells', 'dumbbell', [12, 20], [], ['lateral raise', 'lat raise', 'side raise', 'laterals', 'side laterals']],
    ['Cable lateral raise', 'Cables', 'cable', [12, 20], [], ['cable lateral']],
    ['Machine lateral raise', 'Machines', 'machine', [12, 20], [], []],
    ['Band lateral raise', 'Bands', 'reps', [15, 30], [], []]
  ]),
  ...slot('rear delt', 'Shoulders', ['Back'], [
    ['Face pull', 'Cables', 'cable', [12, 20], [], []],
    ['Reverse pec deck', 'Machines', 'machine', [12, 20], [], ['rear delt fly', 'rear delt machine', 'reverse fly machine', 'rear delt']],
    ['Dumbbell reverse fly', 'Dumbbells', 'dumbbell', [12, 20], [], ['reverse fly', 'rear delt raise']],
    ['Band pull-apart', 'Bands', 'reps', [15, 30], [], []]
  ]),
  ...slot('pulldown', 'Back', ['Biceps'], [
    ['Lat pulldown', 'Cables', 'cable', [8, 12], [], ['pulldown', 'lat pull down', 'pull down', 'lat pull']],
    ['Pull-up', 'Pull-up bar', 'bodyweight', [5, 10], ['Elbow', 'Shoulder'], ['pullup', 'pull up']],
    ['Chin-up', 'Pull-up bar', 'bodyweight', [5, 10], ['Elbow', 'Shoulder'], ['chinup', 'chin up']],
    ['Machine pulldown', 'Machines', 'machine', [8, 12], [], []],
    ['Band pulldown', 'Bands', 'reps', [12, 25], [], []]
  ]),
  ...slot('row', 'Back', ['Biceps', 'Shoulders'], [
    ['Barbell row', 'Barbell', 'barbell', [6, 10], ['Lower back'], ['row', 'bent over row', 'bb row', 'pendlay row']],
    ['Seated cable row', 'Cables', 'cable', [8, 12], [], ['cable row', 'seated row']],
    ['Dumbbell row', 'Dumbbells', 'dumbbell', [8, 12], [], ['db row', 'one arm row', 'single arm row']],
    ['Machine row', 'Machines', 'machine', [8, 12], [], ['chest supported row']],
    ['T-bar row', 'Barbell', 'barbell', [8, 12], ['Lower back'], ['tbar row', 't bar']],
    ['Band row', 'Bands', 'reps', [12, 25], [], []]
  ]),
  ...slot('biceps', 'Biceps', ['Forearms'], [
    ['Barbell curl', 'Barbell', 'barbell', [8, 12], ['Wrist', 'Elbow'], ['bb curl', 'ez curl', 'ez bar curl', 'curl']],
    ['Incline dumbbell curl', 'Dumbbells', 'dumbbell', [8, 12], [], ['incline curl', 'incline db curl']],
    ['Cable curl', 'Cables', 'cable', [10, 15], [], []],
    ['Hammer curl', 'Dumbbells', 'dumbbell', [8, 12], [], ['hammer', 'hammers']],
    ['Dumbbell curl', 'Dumbbells', 'dumbbell', [8, 12], [], ['db curl', 'bicep curl', 'biceps curl']],
    ['Preacher curl', 'Machines', 'machine', [8, 12], ['Elbow'], ['preacher']],
    ['Band curl', 'Bands', 'reps', [12, 25], [], []]
  ]),
  ...slot('triceps', 'Triceps', [], [
    ['Triceps pushdown', 'Cables', 'cable', [10, 15], [], ['pushdown', 'tricep pushdown', 'rope pushdown', 'push down']],
    ['Overhead cable extension', 'Cables', 'cable', [10, 15], ['Elbow'], ['overhead extension', 'cable overhead extension']],
    ['Skull crusher', 'Barbell', 'barbell', [8, 12], ['Elbow'], ['skullcrusher', 'skulls', 'lying triceps extension']],
    ['Dumbbell overhead extension', 'Dumbbells', 'dumbbell', [10, 15], ['Elbow'], ['db overhead extension', 'french press']],
    ['Dip', 'Dip bars', 'bodyweight', [6, 12], ['Shoulder', 'Elbow'], ['dips', 'tricep dips']],
    ['Band pushdown', 'Bands', 'reps', [15, 30], [], []],
    ['Close-grip push-up', null, 'reps', [8, 20], ['Wrist', 'Elbow'], ['diamond push up']]
  ]),
  ...slot('squat', 'Quads', ['Glutes'], [
    ['Back squat', 'Barbell', 'barbell', [6, 10], ['Knee', 'Lower back', 'Hip'], ['squat', 'barbell squat', 'bb squat']],
    ['Leg press', 'Machines', 'machine', [8, 12], ['Knee'], ['legpress']],
    ['Hack squat', 'Machines', 'machine', [8, 12], ['Knee'], ['hack']],
    ['Front squat', 'Barbell', 'barbell', [6, 10], ['Knee', 'Wrist'], []],
    ['Smith squat', 'Smith machine', 'barbell', [8, 12], ['Knee'], []],
    ['Goblet squat', 'Dumbbells', 'dumbbell', [10, 15], ['Knee'], ['goblet']],
    ['Kettlebell squat', 'Kettlebells', 'dumbbell', [10, 15], ['Knee'], []],
    ['Bodyweight squat', null, 'reps', [15, 40], ['Knee'], ['air squat']]
  ]),
  ...slot('hinge', 'Hamstrings', ['Glutes', 'Back'], [
    ['Romanian deadlift', 'Barbell', 'barbell', [6, 10], ['Lower back', 'Hip'], ['rdl', 'stiff leg deadlift', 'sldl']],
    ['Deadlift', 'Barbell', 'barbell', [5, 8], ['Lower back', 'Hip'], ['dead lift', 'conventional deadlift', 'dl']],
    ['Dumbbell Romanian deadlift', 'Dumbbells', 'dumbbell', [8, 12], ['Lower back'], ['db rdl']],
    ['Back extension', 'Machines', 'bodyweight', [10, 15], ['Lower back'], ['hyperextension', 'hypers']],
    ['Kettlebell swing', 'Kettlebells', 'dumbbell', [12, 20], ['Lower back'], ['kb swing']],
    ['Single-leg hip hinge', null, 'reps', [10, 25], [], []]
  ]),
  ...slot('quads', 'Quads', ['Glutes'], [
    ['Leg extension', 'Machines', 'machine', [10, 15], ['Knee'], ['leg ext', 'quad extension']],
    ['Bulgarian split squat', 'Dumbbells', 'dumbbell', [8, 12], ['Knee'], ['bss', 'split squat', 'bulgarian']],
    ['Walking lunge', 'Dumbbells', 'dumbbell', [10, 15], ['Knee'], ['lunge', 'lunges', 'db lunge']],
    ['Step-up', null, 'reps', [10, 25], ['Knee'], []]
  ]),
  ...slot('leg curl', 'Hamstrings', [], [
    ['Lying leg curl', 'Machines', 'machine', [10, 15], [], ['leg curl', 'hamstring curl', 'ham curl']],
    ['Seated leg curl', 'Machines', 'machine', [10, 15], [], []],
    ['Dumbbell leg curl', 'Dumbbells', 'dumbbell', [10, 15], [], []],
    ['Nordic curl', null, 'reps', [4, 12], ['Knee'], ['nordic']]
  ]),
  ...slot('calves', 'Calves', [], [
    ['Standing calf raise', 'Machines', 'machine', [10, 15], ['Ankle'], ['calf raise', 'calves', 'calf']],
    ['Seated calf raise', 'Machines', 'machine', [12, 20], ['Ankle'], ['seated calf', 'seated calves']],
    ['Leg press calf raise', 'Machines', 'machine', [12, 20], ['Ankle'], ['calf press']],
    ['Dumbbell calf raise', 'Dumbbells', 'dumbbell', [12, 20], ['Ankle'], []],
    ['Single-leg calf raise', null, 'reps', [12, 25], ['Ankle'], []]
  ]),
  ...slot('abs', 'Abs', [], [
    ['Cable crunch', 'Cables', 'cable', [10, 15], [], []],
    ['Hanging leg raise', 'Pull-up bar', 'reps', [8, 20], [], ['leg raise', 'hanging knee raise', 'knee raise']],
    ['Machine crunch', 'Machines', 'machine', [10, 15], [], ['ab machine']],
    ['Crunch', null, 'reps', [12, 30], ['Neck'], ['sit up', 'situp', 'abs']]
  ]),
  ...slot('glutes', 'Glutes', ['Hamstrings'], [
    ['Hip thrust', 'Barbell', 'barbell', [8, 12], [], ['barbell hip thrust', 'glute drive']],
    ['Cable kickback', 'Cables', 'cable', [12, 20], [], ['glute kickback', 'kickback']],
    ['Hip abduction', 'Machines', 'machine', [12, 20], [], ['abductor', 'abduction machine']],
    ['Glute bridge', null, 'reps', [12, 30], [], []]
  ]),
  ...slot('forearms', 'Forearms', [], [
    ['Dumbbell wrist curl', 'Dumbbells', 'dumbbell', [12, 20], ['Wrist'], ['wrist curl', 'forearm curl']],
    ['Reverse curl', 'Barbell', 'barbell', [10, 15], ['Wrist', 'Elbow'], []]
  ])
]

const fromCustom = (c: CustomExercise): Exercise => ({
  id: c.id, name: c.name, slot: 'custom', muscle: c.muscle, also: [], needs: null, kind: c.kind,
  repMin: c.kind === 'reps' ? 10 : 8, repMax: c.kind === 'reps' ? 20 : 12, loads: [], aliases: []
})

export const allExercises = (custom: CustomExercise[]) => [...LIBRARY, ...custom.map(fromCustom)]
export const isBodyweight = (e: Exercise) => e.kind === 'bodyweight' || e.kind === 'reps'
