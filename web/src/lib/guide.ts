// Pros, cons and tips for every choice in the setup and in the settings.
// General information, checked 29 Dec 2026. To change a text, edit it here.

export interface Option { title: string; pros: string[]; cons: string[] }
export interface Topic { options: Option[]; tips: string[] }

export const GUIDE = {
  houses: {
    options: [
      { title: '1 house', pros: ['You decide everything alone', 'Simple contracts and one loan'], cons: ['You pay for the whole plot and all fees alone', 'Small plots are hard to find in the city'] },
      { title: '2 houses', pros: ['Two families can buy one bigger plot and share it', 'One builder and the same plan for both can lower the price', 'You know your neighbour'], cons: ['Both families must agree on the plot, plan and time', 'If one family leaves, the project can stop'] },
      { title: '3 houses', pros: ['Shared costs for access road, pipes and planning', 'More power when you ask a builder for a discount'], cons: ['Big plots are rare, and the building plan must allow 3 houses', 'More people means slower decisions'] },
    ],
    tips: ['Check the building plan (Bebauungsplan) before you buy: does it allow this number of houses?', 'Ask if the plot can be legally divided (Realteilung). Then each family owns its own land.', 'Write an agreement before you buy: who pays what, and what happens if one family stops?'],
  },
  type: {
    options: [
      { title: 'Attached', pros: ['Less land for each family', 'Usually cheaper to build: one outside wall less', 'Loses less heat in winter'], cons: ['You can hear your neighbour if the wall is built badly', 'Both houses should be planned and built together', 'Windows on three sides only'] },
      { title: 'Separate', pros: ['More privacy and light from four sides', 'Each family can choose its own plan and time', 'Often easier to sell later'], cons: ['Needs more land, because of the distance to the border', 'More outside walls: higher building and heating costs'] },
    ],
    tips: ['For attached houses, ask for two separate walls with a gap (zweischalige Trennwand) and a written sound protection level.', 'Do not save money on sound protection. It is very hard to fix later.', 'If you own the plot together, you may need each other\'s OK for changes outside. With a divided plot there is much less to agree.'],
  },
  loan: {
    options: [
      { title: 'Each family separately', pros: ['You answer only for your own debt', 'You choose your own bank, interest and repayment', 'Easier if one family wants to sell'], cons: ['Your own salary and savings must be enough', 'Each bank normally wants its own land register entry, so the plot should be divided first'] },
      { title: '2 or 3 families together', pros: ['More income and savings together', 'One bank and one contract'], cons: ['Normally each person owes the whole debt, not only a part', 'You can leave the loan only if the bank agrees', 'Divorce, job loss or death in one family is a problem for all', 'Not every bank does this for several families'] },
    ],
    tips: ['Between friends, separate loans plus a divided plot is usually the safer way.', 'Families can build together and still have separate loans.', 'If you share a loan: write down who pays what, and ask a lawyer or notary before you sign.'],
  },
  people: {
    options: [
      { title: '1 person', pros: ['Only one person has the debt', 'Less paperwork'], cons: ['Only one salary counts, so the loan is smaller', 'No second salary if you lose your job'] },
      { title: '2 people (couple)', pros: ['Two salaries: a bigger loan', 'The bank often sees less risk'], cons: ['Both owe the whole debt, also after a separation'] },
    ],
    tips: ['Check that you can still pay if one salary is missing for some months, for example with a new baby.', 'Both names should be in the land register (Grundbuch) if both pay.', 'Ask about life insurance (Risikolebensversicherung), so one person can keep the house if the other dies.'],
  },
  money: {
    options: [
      { title: 'Use more savings', pros: ['Smaller loan and often lower interest'], cons: ['Less money for problems during building'] },
      { title: 'Keep more savings', pros: ['You are safe if something costs more'], cons: ['Bigger loan and higher monthly payment'] },
    ],
    tips: ['Try to pay at least the buying fees (about 9-12%) from your own money.', 'Keep a reserve of about 10% of the building cost.', 'Say "Konditionsanfrage", not "Kreditanfrage", when you compare banks.', 'Ask KfW and your bank about the right order before you sign with a builder.'],
  },
  houseSize: {
    options: [
      { title: 'Smaller house', pros: ['The strongest way to save: every m² costs money', 'Lower heating cost and less cleaning'], cons: ['Less space for children, guests or home office'] },
      { title: 'Bigger house', pros: ['More space', 'Room for a small flat to rent out, if the plan allows it'], cons: ['Higher loan, heating and repair costs for many years'] },
    ],
    tips: ['Move the slider and watch the budget: 10 m² less changes a lot.', 'A simple rectangle is cheaper than a house with many corners.', 'Prepare the attic now and finish it later, when you have money again.'],
  },
  plotSize: {
    options: [
      { title: 'Smaller plot', pros: ['Lower price and lower buying fees', 'Less garden work'], cons: ['Neighbours are closer', 'The building plan can limit the house size'] },
      { title: 'Bigger plot', pros: ['Garden, privacy and space for later'], cons: ['Expensive in Hamburg', 'Higher fees and higher cost for garden and paths'] },
    ],
    tips: ['Ask for the GRZ in the building plan: with GRZ 0.3 the house can cover 30% of the plot.', 'Order a soil report. Soft ground can make the foundation much more expensive.', 'For two houses, compare one big plot with two small ones.'],
  },
  roof: {
    options: [
      { title: 'Pitched roof', pros: ['Rain and snow run off', 'The attic can be storage or a room', 'No planted roof needed in Hamburg if it is steeper than 10°'], cons: ['Rooms under the roof have sloped walls', 'Solar works best if one side faces a good direction'] },
      { title: 'Flat roof', pros: ['Full rooms on the top floor', 'Modern look, and solar panels can face any direction', 'A planted roof keeps rooms cooler in summer'], cons: ['From 2027 it must be planted in Hamburg: extra cost and weight', 'The seal needs regular checks'] },
    ],
    tips: ['The building plan often says which roof you must build. Check this first.', 'Hamburg: new houses need solar on at least 30% of the roof. Plan it from the start.', 'Hamburg has paid grants for green roofs. Ask if there is still money when you build.'],
  },
  basement: {
    options: [
      { title: 'With basement', pros: ['Space for heating, washing and storage', 'Good on a small plot or on a slope'], cons: ['One of the most expensive extras', 'Risk of water, above all with high groundwater'] },
      { title: 'Without basement', pros: ['Cheaper and faster to build', 'Less risk with water'], cons: ['You need a utility room of about 8-10 m² in the house', 'You cannot add a basement later'] },
    ],
    tips: ['Get the soil report before you decide. It shows the groundwater level.', 'Compare the price with some m² more on the ground floor plus a garden shed.'],
  },
  garage: {
    options: [
      { title: 'With garage', pros: ['The car is dry and safe', 'Extra storage for bikes and tools'], cons: ['Costs money and uses part of the plot'] },
      { title: 'Without garage', pros: ['You save money now', 'More garden'], cons: ['You need another parking place'] },
    ],
    tips: ['A carport is usually much cheaper than a garage.', 'You can build it later. Put the power cable for an electric car in the ground now.', 'Two families can share one double garage or carport.'],
  },
} satisfies Record<string, Topic>;
